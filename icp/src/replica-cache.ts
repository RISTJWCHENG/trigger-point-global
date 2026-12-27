import type { MarketCard, MarketDetail, NotificationView, PortfolioData } from "@/lib/types";

export type FeedSnapshot = {
  cards: MarketCard[];
  leaders: { name: string; amount: number }[];
  shards: number;
  alert: string;
};

export type RegistrySnapshot = {
  shards: number;
  alert: string;
};

const feeds = new Map<string, FeedSnapshot>();
const cards = new Map<string, MarketCard>();
const details = new Map<string, MarketDetail>();
const activities = new Map<string, unknown>();
let registry: RegistrySnapshot | null = null;
let listed: Record<string, unknown>[] | null = null;
let leaders: { name: string; amount: number }[] | null = null;
let portfolio: PortfolioData["positions"] | null = null;
let notes: NotificationView[] | null = null;

export function feedCacheKey(parts: Record<string, string>) {
  return Object.keys(parts)
    .sort()
    .map((key) => `${key}=${parts[key] ?? ""}`)
    .join("&");
}

export function peekFeed(key: string) {
  return feeds.get(key) ?? null;
}

export function saveFeed(key: string, snapshot: FeedSnapshot) {
  feeds.set(key, snapshot);
  for (const card of snapshot.cards) rememberCard(card);
  leaders = snapshot.leaders;
  registry = { shards: snapshot.shards, alert: snapshot.alert };
}

export function rememberCard(card: MarketCard) {
  cards.set(card.slug, card);
  const detail = details.get(card.slug);
  if (detail) {
    details.set(card.slug, {
      ...detail,
      ...card,
      answers: card.answers.length ? card.answers : detail.answers,
      scalar: card.scalar ?? detail.scalar,
    });
  }
}

export function peekCard(slug: string) {
  return cards.get(slug) ?? details.get(slug) ?? null;
}

export function peekDetail(slug: string) {
  return details.get(slug) ?? null;
}

export function saveDetail(detail: MarketDetail) {
  details.set(detail.slug, detail);
  cards.set(detail.slug, detail);
}

export function peekActivity(slug: string) {
  return activities.get(slug) ?? null;
}

export function saveActivity(slug: string, activity: unknown) {
  activities.set(slug, activity);
}

const marketRows = new Map<string, Record<string, unknown>>();

export function peekMarketRow(slug: string) {
  return marketRows.get(slug) ?? null;
}

export function saveMarketRow(slug: string, row: Record<string, unknown>) {
  marketRows.set(slug, row);
}

export function peekRegistry() {
  return registry;
}

export function saveRegistry(next: RegistrySnapshot) {
  registry = next;
}

export function peekListed() {
  return listed;
}

export function saveListed(rows: Record<string, unknown>[]) {
  listed = rows;
}

export function peekLeaders() {
  return leaders;
}

export function saveLeaders(next: { name: string; amount: number }[]) {
  leaders = next;
}

export function peekPortfolio() {
  return portfolio;
}

export function savePortfolio(next: PortfolioData["positions"]) {
  portfolio = next;
}

export function peekNotes() {
  return notes;
}

export function saveNotes(next: NotificationView[]) {
  notes = next;
}

export function detailFromCard(card: MarketCard): MarketDetail {
  return {
    ...card,
    id: card.slug,
    description: "",
    poolYes: 0,
    poolNo: 0,
    p: 0.5,
    ante: 0,
    pot: 0,
    liquidity: 0,
    creatorBlocked: false,
    creatorId: "",
    related: [],
    resolvedAt: card.resolution ? card.createdAt : null,
    resolutionNote: "",
    updates: [],
    bookmarked: false,
    hasAlert: false,
    holdings: [],
    points: card.spark.length
      ? card.spark.map((p, index) => ({ t: index, p, snapshot: { YES: p } }))
      : [{ t: Date.now(), p: card.type === "SCALAR" ? 0.5 : card.probability, snapshot: { YES: card.type === "SCALAR" ? 0.5 : card.probability } }],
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

export function seedMarket(slug: string): MarketDetail | null {
  const detail = peekDetail(slug);
  if (detail && detail.poolYes + detail.poolNo > 0) return detail;
  if (detail) return detail;
  const card = peekCard(slug);
  return card ? detailFromCard(card) : null;
}
