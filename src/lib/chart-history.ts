import { binaryProbability, buyBinary, buyMulti, initialBinaryPool, initialMultiPool, multiProbabilities, sellBinary, sellMulti } from "./cpmm";

export type HistoryTrade = {
  at: number;
  outcome: string;
  side: string;
  amount: number;
  shares: number;
};

export type HistoryPoint = { t: number; p: number; snapshot: Record<string, number> };

/**
 * Replay the stored trades from the opening pool. A chart built only from
 * the last price is a flat line, even when the market moved.
 */
export function chartHistory(input: {
  type: string;
  ante: number;
  p: number;
  createdAt: number;
  probability: number;
  answers: { id: string; text: string }[];
  trades: HistoryTrade[];
}): HistoryPoint[] {
  const trades = [...input.trades].filter((trade) => trade.side === "BUY" || trade.side === "SELL").sort((a, b) => a.at - b.at);
  const opened = Number.isFinite(input.createdAt) && input.createdAt > 0 ? input.createdAt : (trades[0]?.at ?? Date.now()) - 1;
  try {
    if (input.type === "MULTIPLE" || input.type === "NUMERIC") {
      return replayMulti(input.answers, input.ante, opened, trades);
    }
    return replayBinary(input.ante, input.p || 0.5, opened, trades);
  } catch {
    const start = input.type === "BINARY" ? binaryProbability(initialBinaryPool(Math.max(input.ante, 1), input.p || 0.5)) : input.probability;
    const endAt = trades.at(-1)?.at ?? opened + 1;
    return [
      { t: opened, p: start, snapshot: { YES: start } },
      { t: Math.max(endAt, opened + 1), p: input.probability, snapshot: { YES: input.probability } },
    ];
  }
}

function replayBinary(ante: number, p: number, opened: number, trades: HistoryTrade[]): HistoryPoint[] {
  let pool = initialBinaryPool(Math.max(ante, 1), p);
  const first = binaryProbability(pool);
  const points: HistoryPoint[] = [{ t: opened, p: first, snapshot: { YES: first } }];
  for (const trade of trades) {
    const outcome = trade.outcome === "NO" ? "NO" : "YES";
    pool = trade.side === "SELL" ? sellBinary(pool, outcome, trade.shares).pool : buyBinary(pool, outcome, trade.amount).pool;
    const next = binaryProbability(pool);
    points.push({ t: Math.max(trade.at, points[points.length - 1].t + 1), p: next, snapshot: { YES: next } });
  }
  return points;
}

function replayMulti(answers: { id: string; text: string }[], ante: number, opened: number, trades: HistoryTrade[]): HistoryPoint[] {
  if (answers.length < 2) throw new Error("need answers");
  let pool = initialMultiPool(Math.max(ante, 1), answers.map(() => 1));
  const snap = (probs: number[]) => Object.fromEntries(answers.map((answer, index) => [answer.id, probs[index] ?? 0]));
  const first = multiProbabilities(pool.pools);
  const points: HistoryPoint[] = [{ t: opened, p: Math.max(...first), snapshot: snap(first) }];
  for (const trade of trades) {
    const index = answers.findIndex((answer) => answer.text === trade.outcome || answer.id === trade.outcome);
    if (index < 0) continue;
    const next = trade.side === "SELL" ? sellMulti(pool, index, trade.shares) : buyMulti(pool, index, trade.amount);
    pool = next.pool;
    const probs = multiProbabilities(pool.pools);
    points.push({ t: Math.max(trade.at, points[points.length - 1].t + 1), p: Math.max(...probs), snapshot: snap(probs) });
  }
  return points;
}
