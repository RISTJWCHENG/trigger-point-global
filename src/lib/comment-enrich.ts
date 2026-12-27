import { formatPercent } from "./format";
import { tradeOutcomeLabel } from "./scalar";

export const COMMENT_AVATAR_COLORS = [
  "#3d4f63",
  "#4b7a5d",
  "#b3625b",
  "#676be0",
  "#8a6a32",
  "#3e8f78",
  "#7a5a8a",
  "#4a6a8a",
  "#8a5348",
  "#5c6488",
  "#6b7a3d",
  "#8a4a62",
];

export function avatarColorForKey(key: string): string {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return COMMENT_AVATAR_COLORS[(hash >>> 0) % COMMENT_AVATAR_COLORS.length];
}

export type FlatComment = {
  id: string;
  parent: string;
  replies: unknown[];
};

/** Attach every descendant to the root parent so threads stay one reply deep. */
export function flattenCommentThreads<T extends FlatComment>(nodes: T[]): T[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const rootOf = (id: string) => {
    let current = byId.get(id);
    const seen = new Set<string>();
    while (current?.parent && !seen.has(current.id)) {
      seen.add(current.id);
      const parent = byId.get(current.parent);
      if (!parent) break;
      current = parent;
    }
    return current?.id ?? id;
  };
  for (const node of nodes) node.replies = [];
  const roots: T[] = [];
  for (const node of nodes) {
    if (!node.parent) {
      roots.push(node);
      continue;
    }
    const root = byId.get(rootOf(node.id));
    if (root && root.id !== node.id) root.replies.push(node);
    else roots.push(node);
  }
  return roots;
}

function stakeLabel(amount: number) {
  const rounded = Math.round(amount);
  return Math.abs(amount - rounded) < 0.05 ? String(rounded) : amount.toFixed(2);
}

export function tradeNoteFromActivity(
  principal: string,
  trades: { user: string; side: string; outcome: string; amount: number; at: number }[],
  orders: { user: string; outcome: string; limitProb: number; remaining: number; status: string }[],
  marketType: string,
): string | null {
  const trade = trades
    .filter((item) => item.user === principal && item.side !== "SUBSIDY")
    .sort((a, b) => b.at - a.at)[0];
  const order = orders.find((item) => item.user === principal && item.status === "OPEN" && item.remaining > 0);
  if (trade && (trade.side === "BUY" || trade.side === "SELL")) {
    const verb = trade.side === "BUY" ? "bought" : "sold";
    return `${verb} ${stakeLabel(trade.amount)} TP ${tradeOutcomeLabel(marketType, trade.outcome)}`;
  }
  if (order) {
    return `opened a ${stakeLabel(order.remaining)} TP ${tradeOutcomeLabel(marketType, order.outcome)} at ${formatPercent(order.limitProb)} order`;
  }
  return null;
}

export function badgeFromShares(
  marketType: string,
  sharesYes: number,
  sharesNo: number,
  books: { side: string; shares: number }[],
  answers: { id: string; text: string }[],
): string | null {
  if (marketType === "POLL") return null;
  if (marketType === "BINARY" || marketType === "SCALAR") {
    if (sharesYes > 0.01 && sharesYes >= sharesNo) return marketType === "SCALAR" ? "Higher" : "YES";
    if (sharesNo > 0.01) return marketType === "SCALAR" ? "Lower" : "NO";
    return null;
  }
  const best = books.filter((book) => book.shares > 0.01).sort((a, b) => b.shares - a.shares)[0];
  if (!best) return null;
  if (marketType === "INDEPENDENT") {
    const [answerId, side] = best.side.split(":");
    const answer = answers.find((item) => item.id === answerId)?.text;
    if (!answer) return side === "NO" ? "NO" : "YES";
    return `${answer} ${side === "NO" ? "NO" : "YES"}`;
  }
  return answers.find((answer) => answer.id === best.side)?.text ?? best.side;
}
