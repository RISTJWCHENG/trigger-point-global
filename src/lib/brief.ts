export type BriefTrade = { amount: number; outcome: string; side: string; createdAt: string; probBefore: number; probAfter: number };
export type BriefComment = { createdAt: string };

export type BriefKind = "move" | "comments" | "stale" | "largest" | "quiet";

export type MarketBrief = {
  kind: BriefKind;
  headline: string;
  largest: { amount: number; outcome: string; side: string } | null;
  lastMoveHours: number | null;
  recentComments: number;
  pointMove: number | null;
};

function briefOutcome(outcome: string, marketType?: string) {
  if (marketType !== "SCALAR") return outcome;
  if (outcome === "YES" || outcome === "Higher" || outcome === "LONG") return "Higher";
  if (outcome === "NO" || outcome === "Lower" || outcome === "SHORT") return "Lower";
  return outcome;
}

export function marketBrief(input: { trades: BriefTrade[]; comments: BriefComment[]; now?: number; marketType?: string }): MarketBrief {
  const now = input.now ?? Date.now();
  const day = 86_400_000;
  const recentTrades = input.trades.filter((trade) => now - new Date(trade.createdAt).getTime() <= day);
  const recentComments = input.comments.filter((comment) => now - new Date(comment.createdAt).getTime() <= day).length;
  const largest = [...input.trades].sort((a, b) => b.amount - a.amount)[0] ?? null;
  const latest = [...input.trades].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))[0];
  const lastMoveHours = latest ? (now - new Date(latest.createdAt).getTime()) / 3_600_000 : null;
  const windowMove = recentTrades.reduce((sum, trade) => sum + (trade.probAfter - trade.probBefore), 0);
  const pointMove = recentTrades.length ? windowMove : null;
  const fillOutcome = largest ? briefOutcome(largest.outcome, input.marketType) : "";
  let kind: BriefKind = "quiet";
  let headline = "The book has been quiet.";
  if (largest && Math.abs(windowMove) >= 0.03) {
    kind = "move";
    const points = Math.round(windowMove * 100);
    headline = `The price ${points >= 0 ? "rose" : "fell"} ${Math.abs(points)} points in the last day. The largest fill was ${Math.round(largest.amount)} TP ${largest.side.toLowerCase()} ${fillOutcome}.`;
  } else if (recentComments >= 3) {
    kind = "comments";
    headline = `${recentComments} comments landed in the last day, with little price movement.`;
  } else if (lastMoveHours !== null && lastMoveHours > 48) {
    kind = "stale";
    headline = `No trade for ${Math.round(lastMoveHours)} hours.`;
  } else if (largest) {
    kind = "largest";
    headline = `The largest fill on the book is ${Math.round(largest.amount)} TP ${largest.side.toLowerCase()} ${fillOutcome}.`;
  }
  return {
    kind,
    headline,
    largest: largest ? { amount: largest.amount, outcome: largest.outcome, side: largest.side } : null,
    lastMoveHours,
    recentComments,
    pointMove,
  };
}

export function alertCrossed(direction: "above" | "below", threshold: number, before: number, after: number): boolean {
  if (direction === "above") return before < threshold && after >= threshold;
  return before > threshold && after <= threshold;
}

export function resolutionConfidence(input: { hoursToClose: number; liquidity: number; volume: number; spread: number }): {
  score: number;
  label: "Thin" | "Fair" | "Deep";
} {
  const depth = input.liquidity / Math.max(input.volume, 1);
  const depthScore = Math.max(0, Math.min(1, depth / 0.8));
  const spreadScore = Math.max(0, Math.min(1, 1 - input.spread / 0.2));
  const timeScore = input.hoursToClose <= 0 ? 0.2 : input.hoursToClose < 48 ? 0.55 : 0.9;
  const score = Math.max(0, Math.min(1, depthScore * 0.45 + spreadScore * 0.35 + timeScore * 0.2));
  const label = score >= 0.66 ? "Deep" : score >= 0.4 ? "Fair" : "Thin";
  return { score, label };
}
