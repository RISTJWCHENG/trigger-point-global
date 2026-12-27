import { buyBinary, buyMulti, sellBinary, sellMulti } from "./cpmm";
import { buyIndependent, sellIndependent } from "./independent";
import { scalarEstimate } from "./scalar";
import type { MarketDetail } from "./types";

export type TradePreview = {
  shares: number;
  before: number;
  after: number;
  cost: number;
  payout: number;
  proceeds?: number;
  pnl?: number;
  answersAfter?: { id: string; probability: number }[];
  estimateAfter?: number;
};

export function previewBuy(
  market: MarketDetail,
  input: { stake: number; outcome: "YES" | "NO"; answerId: string },
): TradePreview | null {
  if (!(input.stake >= 1) || market.resolution) return null;
  try {
    if (market.type === "BINARY" || market.type === "SCALAR") {
      const trade = buyBinary({ yes: market.poolYes, no: market.poolNo, p: market.p }, input.outcome, input.stake);
      const preview: TradePreview = {
        shares: trade.shares,
        before: trade.probBefore,
        after: trade.probAfter,
        cost: input.stake,
        payout: trade.shares,
      };
      if (market.type === "SCALAR" && market.scalar) {
        preview.estimateAfter = scalarEstimate(trade.probAfter, market.scalar.low, market.scalar.high);
      }
      return preview;
    }
    const index = market.answers.findIndex((answer) => answer.id === input.answerId);
    if (index < 0) return null;
    if (market.type === "INDEPENDENT") {
      const answer = market.answers[index];
      const trade = buyIndependent(answer.pool, answer.probability, input.outcome, input.stake);
      return {
        shares: trade.shares,
        before: trade.probBefore,
        after: trade.probAfter,
        cost: input.stake,
        payout: trade.shares,
        answersAfter: market.answers.map((row) =>
          row.id === answer.id ? { id: row.id, probability: trade.probAfter } : { id: row.id, probability: row.probability },
        ),
      };
    }
    const trade = buyMulti({ pools: market.answers.map((answer) => answer.pool) }, index, input.stake);
    return {
      shares: trade.shares,
      before: trade.probsBefore[index],
      after: trade.probsAfter[index],
      cost: input.stake,
      payout: trade.shares,
      answersAfter: market.answers.map((answer, answerIndex) => ({
        id: answer.id,
        probability: trade.probsAfter[answerIndex],
      })),
    };
  } catch {
    return null;
  }
}

export function previewSell(
  market: MarketDetail,
  input: { shares: number; outcome: "YES" | "NO"; answerId: string; heldShares: number; heldBasis: number },
): TradePreview | null {
  if (!(input.shares > 0) || !(input.heldShares > 0) || market.resolution) return null;
  const shares = Math.min(input.shares, input.heldShares);
  const avg = input.heldShares > 0 ? input.heldBasis / input.heldShares : 0;
  try {
    if (market.type === "BINARY" || market.type === "SCALAR") {
      const trade = sellBinary({ yes: market.poolYes, no: market.poolNo, p: market.p }, input.outcome, shares);
      const preview: TradePreview = {
        shares,
        before: trade.probBefore,
        after: trade.probAfter,
        cost: avg * shares,
        payout: trade.proceeds,
        proceeds: trade.proceeds,
        pnl: trade.proceeds - avg * shares,
      };
      if (market.type === "SCALAR" && market.scalar) {
        preview.estimateAfter = scalarEstimate(trade.probAfter, market.scalar.low, market.scalar.high);
      }
      return preview;
    }
    const index = market.answers.findIndex((answer) => answer.id === input.answerId);
    if (index < 0) return null;
    if (market.type === "INDEPENDENT") {
      const answer = market.answers[index];
      const trade = sellIndependent(answer.pool, answer.probability, input.outcome, shares);
      return {
        shares,
        before: trade.probBefore,
        after: trade.probAfter,
        cost: avg * shares,
        payout: trade.proceeds,
        proceeds: trade.proceeds,
        pnl: trade.proceeds - avg * shares,
        answersAfter: market.answers.map((row) =>
          row.id === answer.id ? { id: row.id, probability: trade.probAfter } : { id: row.id, probability: row.probability },
        ),
      };
    }
    const trade = sellMulti({ pools: market.answers.map((answer) => answer.pool) }, index, shares);
    return {
      shares,
      before: trade.probsBefore[index],
      after: trade.probsAfter[index],
      cost: avg * shares,
      payout: trade.proceeds,
      proceeds: trade.proceeds,
      pnl: trade.proceeds - avg * shares,
      answersAfter: market.answers.map((answer, answerIndex) => ({
        id: answer.id,
        probability: trade.probsAfter[answerIndex],
      })),
    };
  } catch {
    return null;
  }
}
