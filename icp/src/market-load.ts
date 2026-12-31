import { chartHistory } from "@/lib/chart-history";
import { avatarColorForKey, badgeFromShares, flattenCommentThreads, tradeNoteFromActivity } from "@/lib/comment-enrich";
import { holdingNote } from "@/lib/comment-note";
import { binarySpark } from "@/lib/sparkline";
import { SCALAR_HIGH_ID, SCALAR_LOW_ID, scalarBoundsFromAnswers } from "@/lib/scalar";
import type { CommentView, MarketCard as Card, MarketDetail } from "@/lib/types";
import { anonymousActors, currentIdentity, ids, readActors } from "./agent";
import { peekActivity, peekDetail, peekMarketRow, saveActivity, saveDetail, saveMarketRow, seedMarket } from "./replica-cache";

export function num(value: unknown) {
  if (typeof value === "bigint") return Number(value);
  return Number(value ?? 0);
}

export function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function opt(value: unknown) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

export function whoText(value: unknown) {
  if (typeof value === "string") return value;
  if (value && typeof (value as { toText?: () => string }).toText === "function") return (value as { toText: () => string }).toText();
  return "";
}

export function visibleAnswers(answers: { id: string; text: string; probability: number; pool: number; votes: number }[]) {
  return answers.filter((answer) => answer.id !== SCALAR_LOW_ID && answer.id !== SCALAR_HIGH_ID);
}

export function scalarFrom(row: Record<string, unknown>, answers: { id: string; text: string; probability: number; pool: number }[] = []) {
  if (text(row.kind).toUpperCase() !== "SCALAR") return null;
  const stored = scalarBoundsFromAnswers(answers);
  const estimate = Number(row.probability ?? 0);
  if (stored) return { ...stored, estimate };
  return null;
}

export function toCard(row: Record<string, unknown>, shard = ids.market): Card {
  const resolution = opt(row.resolution);
  return {
    slug: text(row.slug),
    question: text(row.question),
    type: (text(row.kind) || "BINARY").toUpperCase() as Card["type"],
    topic: text(row.topic),
    probability: Number(row.probability ?? 0),
    volume: Number(row.volume ?? 0),
    traders: num(row.traders),
    closeAt: new Date(num(row.close_at_ms)).toISOString(),
    createdAt: new Date(num(row.created_at_ms) || Date.now()).toISOString(),
    resolution: typeof resolution === "string" ? resolution : null,
    resolutionProb: null,
    creator: { username: text(row.creator_name) || text(row.creator) || "desk", name: text(row.creator_name) || text(row.creator) || "Desk", avatarColor: "#3d4f63" },
    answers: [],
    change24h: null,
    spark: [],
    scalar: scalarFrom(row),
    ...(shard ? {} : {}),
  };
}

export function toDetail(row: Record<string, unknown>): MarketDetail {
  const card = toCard(row);
  return {
    ...card,
    id: card.slug,
    description: text(row.description),
    poolYes: Number(row.yes ?? 0),
    poolNo: Number(row.no ?? 0),
    p: Number(row.p ?? 0.5),
    ante: Number(row.ante ?? 0),
    pot: Number(row.pot ?? 0),
    liquidity: Number(row.ante ?? 0),
    creatorBlocked: false,
    creatorId: text(row.creator),
    related: [],
    resolvedAt: card.resolution ? card.createdAt : null,
    resolutionNote: "",
    updates: [],
    bookmarked: false,
    hasAlert: false,
    holdings: [],
    points: [],
    comments: [],
    trades: [],
    holders: [],
    limitOrders: [],
    orderBook: { yes: [], no: [] },
    myVote: null,
    creatorRecord: { created: 1, resolved: 0, recent: [] },
    disputes: [],
  };
}

type Activity = {
  kind?: string;
  answers?: Record<string, unknown>[];
  points?: { t: bigint; p: number }[];
  trades?: Record<string, unknown>[];
  orders?: Record<string, unknown>[];
  books?: Record<string, unknown>[];
};

export function applyActivity(detail: MarketDetail, row: Record<string, unknown>, tail: Activity) {
  const rawAnswers = (tail.answers || []).map((answer) => ({
    id: text(answer.id),
    text: text(answer.text),
    probability: Number(answer.probability),
    pool: Number(answer.pool),
    votes: 0,
  }));
  detail.type = ((text(tail.kind) || detail.type) as Card["type"]);
  detail.answers = visibleAnswers(rawAnswers);
  detail.scalar = scalarFrom({ ...row, kind: tail.kind || detail.type }, rawAnswers);
  const me = currentIdentity()?.getPrincipal().toText() || "";
  const books = (tail.books || []).filter((book) => whoText(book.user) === me && Number(book.shares) > 1e-8);
  if (detail.type === "BINARY" || detail.type === "SCALAR") {
    const yes = books.find((book) => text(book.side) === "YES");
    const no = books.find((book) => text(book.side) === "NO");
    const shareYes = ((row.shares_yes as { user?: unknown; amount?: number }[]) || []).find((share) => whoText(share.user) === me);
    const shareNo = ((row.shares_no as { user?: unknown; amount?: number }[]) || []).find((share) => whoText(share.user) === me);
    const sharesYes = Number(yes?.shares ?? shareYes?.amount ?? 0);
    const sharesNo = Number(no?.shares ?? shareNo?.amount ?? 0);
    detail.holdings = [{
      answerId: "",
      sharesYes,
      sharesNo,
      shares: sharesYes + sharesNo,
      costBasisYes: Number(yes?.invested ?? 0),
      costBasisNo: Number(no?.invested ?? 0),
      invested: Number(yes?.invested ?? 0) + Number(no?.invested ?? 0),
    }];
  } else if (detail.type === "INDEPENDENT") {
    detail.holdings = detail.answers.map((answer) => {
      const yes = books.find((book) => text(book.side) === `${answer.id}:YES`);
      const no = books.find((book) => text(book.side) === `${answer.id}:NO`);
      return {
        answerId: answer.id,
        sharesYes: Number(yes?.shares ?? 0),
        sharesNo: Number(no?.shares ?? 0),
        shares: Number(yes?.shares ?? 0) + Number(no?.shares ?? 0),
        costBasisYes: Number(yes?.invested ?? 0),
        costBasisNo: Number(no?.invested ?? 0),
        invested: Number(yes?.invested ?? 0) + Number(no?.invested ?? 0),
      };
    });
  } else {
    detail.holdings = books.map((book) => ({
      answerId: text(book.side),
      sharesYes: Number(book.shares),
      sharesNo: 0,
      shares: Number(book.shares),
      costBasisYes: Number(book.invested),
      costBasisNo: 0,
      invested: Number(book.invested),
    }));
  }
  detail.trades = (tail.trades || []).map((trade) => ({
    id: text(trade.id),
    user: { username: text(trade.name) || "trader", name: text(trade.name) || "Trader", avatarColor: "#3d4f63" },
    outcome: text(trade.outcome),
    side: text(trade.side),
    amount: Number(trade.amount),
    shares: Number(trade.shares),
    probBefore: Number(trade.before),
    probAfter: Number(trade.after),
    createdAt: new Date(Number(trade.at)).toISOString(),
  }));
  detail.points = chartHistory({
    type: detail.type,
    ante: detail.ante,
    p: detail.p,
    createdAt: Date.parse(detail.createdAt),
    probability: detail.probability,
    answers: detail.answers,
    trades: detail.trades.map((trade) => ({ at: Date.parse(trade.createdAt), outcome: trade.outcome, side: trade.side, amount: trade.amount, shares: trade.shares })),
  });
  const openOrders = (tail.orders || []).filter((order) => text(order.status) === "OPEN");
  const bookSide = (want: "YES" | "NO", answerId?: string) => {
    const totals = new Map<number, number>();
    for (const order of openOrders) {
      const raw = text(order.outcome);
      const cut = raw.lastIndexOf(":");
      const prefixed = cut > 0 && (raw.endsWith(":YES") || raw.endsWith(":NO"));
      if (answerId) {
        if (!prefixed || raw.slice(0, cut) !== answerId) continue;
      } else if (prefixed) {
        continue;
      }
      const side = raw.endsWith(":NO") || raw === "NO" ? "NO" : raw.endsWith(":YES") || raw === "YES" ? "YES" : "";
      if (side !== want) continue;
      const price = Math.round(Number(order.limit_prob) * 1000) / 1000;
      totals.set(price, (totals.get(price) ?? 0) + Number(order.remaining));
    }
    return [...totals.entries()].map(([limitProb, amount]) => ({ limitProb, amount })).sort((a, b) => b.limitProb - a.limitProb);
  };
  if (detail.type === "BINARY" || detail.type === "SCALAR") {
    detail.orderBook = { yes: bookSide("YES"), no: bookSide("NO") };
  }
  if (detail.type === "INDEPENDENT") {
    detail.answerBooks = detail.answers.map((answer) => ({
      answerId: answer.id,
      yes: bookSide("YES", answer.id),
      no: bookSide("NO", answer.id),
    }));
    const first = detail.answerBooks[0];
    detail.orderBook = first ? { yes: first.yes, no: first.no } : { yes: [], no: [] };
  }
  detail.limitOrders = openOrders.map((order) => {
    const raw = text(order.outcome);
    const outcome = detail.type === "SCALAR" ? (raw === "NO" ? "Lower" : raw === "YES" ? "Higher" : raw) : raw;
    return {
      id: text(order.id),
      user: { username: "trader", name: "Trader", avatarColor: "#3d4f63" },
      outcome,
      limitProb: Number(order.limit_prob),
      remaining: Number(order.remaining),
      mine: Boolean(me) && whoText(order.user) === me,
    };
  });
  return { rawAnswers, points: (tail.points || []).map((point) => ({ t: num(point.t), p: Number(point.p) })) };
}

export function applyCardActivity(card: Card, row: Record<string, unknown>, extra: Record<string, unknown> | undefined, tail: Activity): Card {
  const points = (tail.points || []).map((point) => ({ t: num(point.t), p: Number(point.p) }));
  const spark = card.type === "BINARY" ? binarySpark(points, card.probability) : card.spark;
  const rawAnswers = (tail.answers || []).map((answer) => ({
    id: text(answer.id),
    text: text(answer.text),
    probability: Number(answer.probability),
    pool: Number(answer.pool),
    votes: 0,
  }));
  const answers = visibleAnswers(rawAnswers);
  const kind = (text(tail.kind) || card.type).toUpperCase() as Card["type"];
  if (kind === "BINARY") return { ...card, type: kind, spark };
  if (kind === "SCALAR") {
    return {
      ...card,
      type: kind,
      scalar: scalarFrom({ ...row, ...(extra || {}), kind: "SCALAR" }, rawAnswers),
    };
  }
  if (!answers.length) return { ...card, type: kind };
  const leader = [...answers].sort((a, b) => b.probability - a.probability)[0];
  return { ...card, type: kind, answers, probability: leader?.probability ?? card.probability };
}

function shareAmount(rows: unknown, principal: string) {
  if (!Array.isArray(rows)) return 0;
  const hit = rows.find((row) => whoText((row as { user?: unknown }).user) === principal);
  return Number((hit as { amount?: number } | undefined)?.amount ?? 0);
}

function commentsFrom(rows: Record<string, unknown>[], detail: MarketDetail) {
  const me = currentIdentity()?.getPrincipal().toText() || "";
  const tail = (peekActivity(detail.slug) || {}) as Activity;
  const marketRow = peekMarketRow(detail.slug) || {};
  const trades = (tail.trades || []).map((trade) => ({
    user: whoText(trade.user),
    name: text(trade.name),
    side: text(trade.side),
    outcome: text(trade.outcome),
    amount: Number(trade.amount),
    at: Number(trade.at),
  }));
  const orders = (tail.orders || []).map((order) => ({
    user: whoText(order.user),
    outcome: text(order.outcome),
    limitProb: Number(order.limit_prob),
    remaining: Number(order.remaining),
    status: text(order.status),
  }));
  const books = (tail.books || []).map((book) => ({
    user: whoText(book.user),
    side: text(book.side),
    shares: Number(book.shares),
  }));
  const nameOf = (principal: string) => trades.find((trade) => trade.user === principal && trade.name)?.name || principal.slice(0, 11);
  let likes: Record<string, boolean> = {};
  try {
    likes = JSON.parse(localStorage.getItem("tpg-comment-likes") || "{}") as Record<string, boolean>;
  } catch {
    likes = {};
  }
  const nodes = rows.map((item) => {
    const author = text(item.author);
    const badge = badgeFromShares(
      detail.type,
      shareAmount(marketRow.shares_yes, author),
      shareAmount(marketRow.shares_no, author),
      books.filter((book) => book.user === author),
      detail.answers,
    );
    const tradeNote = tradeNoteFromActivity(author, trades, orders, detail.type) ?? holdingNote(badge);
    const liked = Boolean(likes[text(item.id)]);
    return {
      id: text(item.id),
      body: text(item.body),
      createdAt: new Date(Number(item.at)).toISOString(),
      editedAt: null,
      deleted: false,
      likes: liked ? 1 : 0,
      liked,
      mine: author === me,
      user: { username: author.slice(0, 11), name: nameOf(author), avatarColor: avatarColorForKey(author) },
      badge,
      tradeNote,
      isCreator: author === detail.creatorId || author === whoText(marketRow.creator),
      replies: [] as CommentView[],
      parent: text(item.parent),
    };
  });
  return flattenCommentThreads(nodes);
}

export async function loadMarketCore(slug: string): Promise<MarketDetail | null> {
  const { market } = await readActors();
  const [row, tail] = await Promise.all([
    market.get_market(slug) as Promise<[] | [Record<string, unknown>]>,
    market.activity(slug) as Promise<Activity>,
  ]);
  if (!row[0]) return null;
  saveActivity(slug, tail);
  saveMarketRow(slug, row[0]);
  const detail = toDetail({ ...row[0], kind: tail.kind });
  applyActivity(detail, row[0], tail);
  const previous = peekDetail(slug);
  if (previous?.comments.length) detail.comments = previous.comments;
  saveDetail(detail);
  return detail;
}

export async function loadMarketSocial(slug: string, detail: MarketDetail): Promise<MarketDetail> {
  const { social } = await anonymousActors();
  if (!social) return detail;
  const next = { ...detail, answers: detail.answers.map((answer) => ({ ...answer })), comments: detail.comments };
  const comments = social.list_comments(slug) as Promise<Record<string, unknown>[]>;
  const wantsTally = (detail.type === "MULTIPLE" || detail.type === "NUMERIC" || detail.type === "INDEPENDENT" || detail.type === "POLL") && detail.answers.length > 0;
  const tally = wantsTally ? (social.poll_tally(slug, detail.answers.map((answer) => answer.id)) as Promise<[string, number][]>) : Promise.resolve([] as [string, number][]);
  const [rows, votes] = await Promise.all([comments, tally]);
  next.comments = commentsFrom(rows, next);
  for (const [id, count] of votes) {
    const answer = next.answers.find((item) => item.id === id);
    if (answer) answer.votes = Number(count);
  }
  saveDetail(next);
  return next;
}

const inflight = new Map<string, Promise<MarketDetail | null>>();

export function prefetchMarket(slug: string) {
  if (!slug || inflight.has(slug)) return inflight.get(slug);
  const pending = loadMarketCore(slug)
    .then(async (detail) => {
      if (!detail) return null;
      void loadMarketSocial(slug, detail).catch(() => undefined);
      return detail;
    })
    .finally(() => {
      inflight.delete(slug);
    });
  inflight.set(slug, pending);
  return pending;
}

export function cachedMarket(slug: string) {
  return seedMarket(slug);
}
