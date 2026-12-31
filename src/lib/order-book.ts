export type RestingOrder = {
  outcome: "YES" | "NO" | string;
  limitProb: number;
  remaining: number;
};

export type BookLevel = { limitProb: number; amount: number };

function sideOf(outcome: string): "YES" | "NO" | "" {
  if (outcome === "YES" || outcome.endsWith(":YES")) return "YES";
  if (outcome === "NO" || outcome.endsWith(":NO")) return "NO";
  return "";
}

function answerOf(outcome: string): string | null {
  const cut = outcome.lastIndexOf(":");
  if (cut <= 0) return null;
  const side = outcome.slice(cut + 1);
  if (side !== "YES" && side !== "NO") return null;
  return outcome.slice(0, cut);
}

export function aggregateOrderBook(orders: RestingOrder[], answerId?: string) {
  const levels = (want: "YES" | "NO"): BookLevel[] => {
    const totals = new Map<number, number>();
    for (const order of orders) {
      if (!(order.remaining > 0) || sideOf(order.outcome) !== want) continue;
      if (answerId && answerOf(order.outcome) !== answerId) continue;
      if (!answerId && answerOf(order.outcome)) continue;
      const price = Math.round(order.limitProb * 1000) / 1000;
      totals.set(price, (totals.get(price) ?? 0) + order.remaining);
    }
    return [...totals.entries()]
      .map(([limitProb, amount]) => ({ limitProb, amount }))
      .sort((a, b) => b.limitProb - a.limitProb);
  };
  return { yes: levels("YES"), no: levels("NO") };
}

export function aggregateAnswerBooks(orders: RestingOrder[], answerIds: string[]) {
  return answerIds.map((answerId) => ({ answerId, ...aggregateOrderBook(orders, answerId) }));
}
