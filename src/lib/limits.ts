import { binaryProbability, buyBinary, buyMulti, multiProbabilities, type BinaryPool } from "./cpmm";
import { buy, type LedgerMarket, type TradeFill, type Wallet } from "./ledger";
import { scalarLongProb } from "./scalar";

export type LimitOrderState = {
  id: string;
  userId: string;
  outcome: "YES" | "NO" | string;
  /** Set when the order buys one answer of a multiple-choice or numeric market. */
  answerId?: string;
  /** Highest price, in probability, the trader will pay for this outcome. */
  limitProb: number;
  remaining: number;
  status: "OPEN" | "FILLED" | "CANCELLED";
  createdAt: number;
};

export function outcomePrice(probability: number, outcome: "YES" | "NO"): number {
  return outcome === "YES" ? probability : 1 - probability;
}

function binarySide(outcome: string): "YES" | "NO" {
  return outcome === "NO" ? "NO" : "YES";
}

export function limitIsCrossing(probability: number, order: Pick<LimitOrderState, "outcome" | "limitProb" | "status" | "remaining">): boolean {
  if (order.status !== "OPEN" || order.remaining < 1) return false;
  return outcomePrice(probability, binarySide(order.outcome)) < order.limitProb - 1e-8;
}

/**
 * Largest stake, at least 1 TP and at most `budget`, that buys `outcome`
 * without pushing its price above `limitProb`. Returns 0 when the order
 * should keep resting.
 */
export function stakeWithinLimit(pool: BinaryPool, outcome: "YES" | "NO", limitProb: number, budget: number): number {
  if (!(budget >= 1) || !(limitProb > 0) || !(limitProb < 1)) return 0;
  const start = binaryProbability(pool);
  if (outcomePrice(start, outcome) >= limitProb - 1e-8) return 0;

  const within = (amount: number) => {
    const trade = buyBinary(pool, outcome, amount);
    return outcomePrice(trade.probAfter, outcome) <= limitProb + 1e-6;
  };

  if (within(budget)) return budget;

  let lo = 0;
  let hi = budget;
  for (let step = 0; step < 48; step++) {
    const mid = (lo + hi) / 2;
    try {
      if (mid >= 1 && within(mid)) lo = mid;
      else hi = mid;
    } catch {
      hi = mid;
    }
  }
  return lo >= 1 ? lo : 0;
}

/** Largest stake that buys `index` without pushing that answer above `limitProb`. */
export function stakeWithinAnswerLimit(pools: number[], index: number, limitProb: number, budget: number): number {
  if (!(budget >= 1) || !(limitProb > 0) || !(limitProb < 1)) return 0;
  if (index < 0 || index >= pools.length) return 0;
  const start = multiProbabilities(pools)[index];
  if (start >= limitProb - 1e-8) return 0;
  const within = (amount: number) => {
    const trade = buyMulti({ pools }, index, amount);
    return trade.probsAfter[index] <= limitProb + 1e-6;
  };
  if (within(budget)) return budget;
  let lo = 0;
  let hi = budget;
  for (let step = 0; step < 48; step++) {
    const mid = (lo + hi) / 2;
    try {
      if (mid >= 1 && within(mid)) lo = mid;
      else hi = mid;
    } catch {
      hi = mid;
    }
  }
  return lo >= 1 ? lo : 0;
}

/**
 * Fill resting limits on a multiple-choice or numeric market.
 * Each order names one answer and a maximum probability for that answer.
 */
export function fillAnswerLimitOrders(market: LedgerMarket, wallets: Map<string, Wallet>, orders: LimitOrderState[]): TradeFill[] {
  if (market.type !== "MULTIPLE" || market.resolution) return [];
  const fills: TradeFill[] = [];
  for (let guard = 0; guard < 24; guard++) {
    const crossing = orders
      .filter((order) => {
        if (order.status !== "OPEN" || order.remaining < 1 || !order.answerId) return false;
        const answer = market.answers.find((item) => item.id === order.answerId);
        return !!answer && answer.probability < order.limitProb - 1e-8;
      })
      .sort((a, b) => b.limitProb - a.limitProb || a.createdAt - b.createdAt);
    const order = crossing[0];
    if (!order?.answerId) break;
    const wallet = wallets.get(order.userId);
    const index = market.answers.findIndex((item) => item.id === order.answerId);
    if (!wallet || index < 0) break;
    const spend = stakeWithinAnswerLimit(
      market.answers.map((item) => item.pool),
      index,
      order.limitProb,
      order.remaining,
    );
    if (spend < 1) break;
    wallet.balance += spend;
    const fill = buy(market, wallet, { amount: spend, answerId: order.answerId });
    order.remaining = Math.max(0, order.remaining - spend);
    if (order.remaining < 1) {
      wallet.balance += order.remaining;
      order.remaining = 0;
      order.status = "FILLED";
    }
    fills.push(fill);
  }
  return fills;
}

/**
 * Fill resting binary limit orders that the current price already crosses.
 * Escrowed funds sit outside the wallet: each fill returns the spent slice
 * to the wallet and then runs a normal buy, so balances stay consistent.
 */
export function fillLimitOrders(market: LedgerMarket, wallets: Map<string, Wallet>, orders: LimitOrderState[]): TradeFill[] {
  if ((market.type !== "BINARY" && market.type !== "SCALAR") || market.resolution) return [];
  const fills: TradeFill[] = [];
  for (let guard = 0; guard < 24; guard++) {
    const longProb =
      market.type === "SCALAR" && market.scalar
        ? scalarLongProb(market.probability, market.scalar.low, market.scalar.high)
        : market.probability;
    const crossing = orders
      .filter((order) => limitIsCrossing(longProb, order))
      .sort((a, b) => b.limitProb - a.limitProb || a.createdAt - b.createdAt);
    const order = crossing[0];
    if (!order) break;
    const wallet = wallets.get(order.userId);
    if (!wallet) break;
    const side = binarySide(order.outcome);
    const spend = stakeWithinLimit(
      { yes: market.poolYes, no: market.poolNo, p: market.p },
      side,
      order.limitProb,
      order.remaining,
    );
    if (spend < 1) break;
    wallet.balance += spend;
    const fill = buy(market, wallet, { amount: spend, outcome: side });
    order.remaining = Math.max(0, order.remaining - spend);
    if (order.remaining < 1) {
      wallet.balance += order.remaining;
      order.remaining = 0;
      order.status = "FILLED";
    }
    fills.push(fill);
  }
  return fills;
}

export function cancelLimitOrder(order: LimitOrderState, wallet: Wallet): number {
  if (order.status !== "OPEN") return 0;
  const refund = Math.max(0, order.remaining);
  wallet.balance += refund;
  order.remaining = 0;
  order.status = "CANCELLED";
  return refund;
}
