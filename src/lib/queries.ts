import { TOPICS } from "./constants";
import { filtersFromParams, loosenFilters, marketMatches, topicLabel, type MineContext, type SearchableMarket } from "./search-query";
import { prisma } from "./db";
import { quoteBinarySell, quoteMultiSell } from "./cpmm";
import { aggregateAnswerBooks, aggregateOrderBook } from "./order-book";
import { formatPercent, formatTp } from "./format";
import { relatedMarkets } from "./related";
import { parseScalarNote, tradeOutcomeLabel } from "./scalar";
import { brierScore } from "./desk";
import { tallyPoll } from "./polls";
import type {
  AnswerView,
  CommentView,
  Creator,
  LeaderRow,
  MarketCard,
  MarketDetail,
  NotificationView,
  PortfolioData,
  PositionRow,
  RailTrade,
  TopicSummary,
  TradeHistoryRow,
} from "./types";

const creatorSelect = { username: true, name: true, avatarColor: true, isBot: true } as const;

type MarketRecord = {
  slug: string;
  question: string;
  type: string;
  topic: string;
  probability: number;
  volume: number;
  traderCount: number;
  closeAt: Date;
  createdAt: Date;
  resolvedAt: Date | null;
  resolution: string | null;
  resolutionProb: number | null;
  resolutionNote?: string;
  poolYes?: number;
  poolNo?: number;
  creator: Creator;
  answers: { id: string; text: string; probability: number; pool: number; sortIndex: number }[];
  points?: { createdAt: Date; probability: number; snapshot: string }[];
  pollVotes?: { userId: string; answerId: string }[];
};

function asType(type: string): "BINARY" | "MULTIPLE" | "POLL" | "NUMERIC" | "INDEPENDENT" | "SCALAR" {
  if (type === "MULTIPLE" || type === "POLL" || type === "NUMERIC" || type === "INDEPENDENT" || type === "SCALAR") return type;
  return "BINARY";
}

function toCard(market: MarketRecord): MarketCard {
  const answers = [...market.answers].sort((a, b) => a.sortIndex - b.sortIndex);
  const tally =
    market.type === "POLL"
      ? tallyPoll(
          answers.map((answer) => answer.id),
          (market.pollVotes ?? []).map((vote) => ({ userId: vote.userId, answerId: vote.answerId })),
        )
      : null;
  return {
    slug: market.slug,
    question: market.question,
    type: asType(market.type),
    topic: market.topic,
    probability: tally && tally.total > 0 ? Math.max(...tally.shares.map((row) => row.share)) : market.probability,
    volume: market.volume,
    traders: market.traderCount,
    closeAt: market.closeAt.toISOString(),
    createdAt: market.createdAt.toISOString(),
    resolution: market.resolution,
    resolutionProb: market.resolutionProb,
    creator: market.creator,
    answers: answers.map((answer) => {
      const row = tally?.shares.find((share) => share.answerId === answer.id);
      return {
        id: answer.id,
        text: answer.text,
        probability: row ? row.share : answer.probability,
        pool: answer.pool,
        votes: row?.votes ?? 0,
      };
    }),
    ...seriesForCard(market),
    scalar: scalarOf(market),
  };
}

function scalarOf(market: MarketRecord): MarketCard["scalar"] {
  if (market.type !== "SCALAR") return null;
  const stored = parseScalarNote(market.resolutionNote);
  if (stored) {
    return { ...stored, estimate: market.probability };
  }
  const [label, unit] = (market.resolutionNote || "Value|").split("|");
  return {
    low: market.poolYes ?? 0,
    high: market.poolNo ?? 1,
    estimate: market.probability,
    unit: unit || "",
    label: label || "Value",
  };
}

function seriesForCard(market: MarketRecord): { change24h: number | null; spark: number[] } {
  const points = market.points ?? [];
  if (!points.length) return { change24h: null, spark: [] };
  const answers = [...market.answers].sort((a, b) => b.probability - a.probability);
  const leader = answers[0]?.id;
  const readPoint = (point: { probability: number; snapshot: string }) => {
    const snapshot = safeSnapshot(point.snapshot);
    if (market.type !== "MULTIPLE") return snapshot.YES ?? point.probability;
    const value = leader ? snapshot[leader] : undefined;
    return typeof value === "number" ? value : point.probability;
  };
  const values = points.map(readPoint);
  const latest = points[points.length - 1];
  const prior = [...points].reverse().find((point) => latest.createdAt.getTime() - point.createdAt.getTime() >= 86_400_000);
  const priorValue = prior ? readPoint(prior) : null;
  const weekAgo = Date.now() - 7 * 86_400_000;
  const recent = points.filter((point) => point.createdAt.getTime() >= weekAgo);
  const anchor = [...points].reverse().find((point) => point.createdAt.getTime() < weekAgo);
  const windowPoints = anchor ? [anchor, ...recent] : recent;
  const windowValues = windowPoints.map(readPoint);
  const step = Math.max(1, Math.ceil(windowValues.length / 18));
  const spark = windowValues.filter((_, index) => index % step === 0 || index === windowValues.length - 1);
  return {
    change24h: priorValue === null ? null : values[values.length - 1] - priorValue,
    spark,
  };
}

const marketInclude = {
  creator: { select: creatorSelect },
  answers: true,
  points: { select: { createdAt: true, probability: true, snapshot: true }, orderBy: { createdAt: "asc" as const } },
  pollVotes: { select: { userId: true, answerId: true } },
} as const;

export async function getFeed(filters: {
  q?: string;
  topic?: string;
  sort?: string;
  type?: string;
  fy?: string;
  saved?: string;
  userId?: string | null;
  status?: string;
  closing?: string;
  params?: URLSearchParams;
}) {
  const result = await queryFeed(filters);
  return result.items;
}

export async function queryFeed(filters: {
  q?: string;
  topic?: string;
  sort?: string;
  type?: string;
  fy?: string;
  saved?: string;
  userId?: string | null;
  status?: string;
  closing?: string;
  params?: URLSearchParams;
}) {
  const markets = await prisma.market.findMany({ include: marketInclude });
  const params = filters.params ?? new URLSearchParams();
  if (!filters.params) {
    if (filters.q) params.set("q", filters.q);
    if (filters.topic) params.set("topic", filters.topic);
    if (filters.type) params.set("type", filters.type);
    if (filters.status) params.set("status", filters.status);
    if (filters.closing) params.set("closing", filters.closing);
    if (filters.saved === "1") params.set("mine", "saved");
  }
  const spec = filtersFromParams(params);
  let interest = new Set<string>();
  let followed = new Set<string>();
  if (filters.fy === "1" && filters.userId) {
    const [positions, follows, topicFollows] = await Promise.all([
      prisma.position.findMany({
        where: { userId: filters.userId },
        select: { market: { select: { topic: true } } },
      }),
      prisma.follow.findMany({ where: { followerId: filters.userId }, select: { followingId: true } }),
      prisma.topicFollow.findMany({ where: { userId: filters.userId }, select: { topic: true } }),
    ]);
    interest = new Set(positions.map((position) => position.market.topic));
    for (const row of topicFollows) {
      const label = TOPICS.find((topic) => topic.id === row.topic)?.label;
      if (label) interest.add(label);
    }
    followed = new Set(follows.map((follow) => follow.followingId));
  }

  const mine: MineContext = {
    saved: new Set<string>(),
    positions: new Set<string>(),
    created: new Set<string>(),
    followedTopics: new Set<string>(),
  };
  if (filters.userId && (spec.mine.length || filters.saved === "1")) {
    const [marks, positions, topicFollows] = await Promise.all([
      prisma.bookmark.findMany({ where: { userId: filters.userId }, select: { marketId: true } }),
      prisma.position.findMany({ where: { userId: filters.userId, OR: [{ shares: { gt: 0.01 } }, { sharesYes: { gt: 0.01 } }, { sharesNo: { gt: 0.01 } }] }, select: { marketId: true } }),
      prisma.topicFollow.findMany({ where: { userId: filters.userId }, select: { topic: true } }),
    ]);
    mine.saved = new Set(marks.map((mark) => mark.marketId));
    mine.positions = new Set(positions.map((position) => position.marketId));
    mine.created = new Set(markets.filter((market) => market.creatorId === filters.userId).map((market) => market.id));
    mine.followedTopics = new Set(topicFollows.map((row) => topicLabel(row.topic)));
    for (const row of topicFollows) {
      const label = TOPICS.find((topic) => topic.id === row.topic)?.label;
      if (label) mine.followedTopics.add(label);
    }
  }
  if (filters.saved === "1" && !spec.mine.includes("saved")) spec.mine.push("saved");

  const searchable = new Map(markets.map((market) => [market.id, toSearchable(market)]));
  let rows = markets.filter((market) => marketMatches(searchable.get(market.id)!, spec, mine));
  if ((filters.sort === "resolved" || filters.sort === "fresh") && !spec.statuses.includes("resolved")) {
    rows = rows.filter((market) => market.resolution);
  }

  const loosened = loosenFilters([...searchable.values()], spec, mine);
  const now = Date.now();
  const score = (market: (typeof rows)[number]) => {
    const ageHours = Math.max(1, (now - market.createdAt.getTime()) / 3_600_000);
    const base = (market.volume + 40) / Math.pow(ageHours, 0.62);
    const topicBoost = interest.has(market.topic) ? 1.4 : 1;
    const followBoost = followed.has(market.creatorId) ? 1.8 : 1;
    return base * topicBoost * followBoost;
  };

  const sort = filters.sort || "trending";
  rows.sort((a, b) => {
    if (sort === "new") return b.createdAt.getTime() - a.createdAt.getTime();
    if (sort === "volume") return b.volume - a.volume;
    if (sort === "closing") {
      if (!!a.resolution !== !!b.resolution) return a.resolution ? 1 : -1;
      return a.closeAt.getTime() - b.closeAt.getTime();
    }
    if (sort === "resolved" || sort === "fresh") return (b.resolvedAt?.getTime() ?? 0) - (a.resolvedAt?.getTime() ?? 0);
    if (sort === "movers") return Math.abs(seriesForCard(b).change24h ?? 0) - Math.abs(seriesForCard(a).change24h ?? 0);
    if (sort === "liquid") return b.liquidity - a.liquidity;
    if (!!a.resolution !== !!b.resolution) return a.resolution ? 1 : -1;
    return score(b) - score(a);
  });

  return { items: rows.map(toCard), total: rows.length, loosened };
}

function toSearchable(market: MarketRecord & { id: string; description: string; liquidity: number; creatorId: string; creator: { username: string; name: string } }): SearchableMarket {
  return {
    id: market.id,
    topic: market.topic,
    type: market.type,
    probability: market.probability,
    volume: market.volume,
    liquidity: market.liquidity,
    closeAt: market.closeAt.getTime(),
    resolution: market.resolution,
    creatorUsername: market.creator.username,
    creatorId: market.creatorId,
    haystack: `${market.question} ${market.description} ${market.creator.username} ${market.creator.name} ${market.answers.map((answer) => answer.text).join(" ")}`.toLowerCase(),
  };
}

export async function getTopics(): Promise<TopicSummary[]> {
  const markets = await prisma.market.findMany({ select: { topic: true, volume: true, resolution: true } });
  return TOPICS.filter((topic) => topic.id !== "all").map((topic) => {
    const rows = markets.filter((market) => market.topic === topic.label);
    return {
      id: topic.id,
      label: topic.label,
      blurb: topic.blurb,
      count: rows.length,
      open: rows.filter((market) => !market.resolution).length,
      volume: rows.reduce((sum, market) => sum + market.volume, 0),
    };
  });
}

function badgeFor(
  type: "BINARY" | "MULTIPLE" | "POLL" | "NUMERIC" | "INDEPENDENT" | "SCALAR",
  positions: { userId: string; answerId: string; sharesYes: number; sharesNo: number; shares: number }[],
  answers: AnswerView[],
  userId: string,
) {
  const mine = positions.filter((position) => position.userId === userId);
  if (type === "POLL") return null;
  if (type === "BINARY" || type === "SCALAR") {
    const position = mine[0];
    if (!position) return null;
    if (position.sharesYes > 0.01 && position.sharesYes >= position.sharesNo) return type === "SCALAR" ? "Higher" : "YES";
    if (position.sharesNo > 0.01) return type === "SCALAR" ? "Lower" : "NO";
    return null;
  }
  const best = mine.filter((position) => position.shares > 0.01).sort((a, b) => b.shares - a.shares)[0];
  if (!best) return null;
  return answers.find((answer) => answer.id === best.answerId)?.text ?? null;
}

export async function getMarketPreview(slug: string): Promise<MarketCard | null> {
  const market = await prisma.market.findUnique({
    where: { slug },
    include: marketInclude,
  });
  return market ? toCard(market) : null;
}

export async function getMarket(slug: string, viewerId?: string | null): Promise<MarketDetail | null> {
  const market = await prisma.market.findUnique({
    where: { slug },
    include: {
      creator: { select: creatorSelect },
      answers: true,
      points: { orderBy: { createdAt: "asc" } },
      comments: {
        include: { user: { select: creatorSelect }, likes: { select: { userId: true } } },
        orderBy: { createdAt: "asc" },
      },
      trades: { include: { user: { select: creatorSelect } }, orderBy: { createdAt: "desc" }, take: 80 },
      positions: { include: { user: { select: creatorSelect } } },
      limitOrders: {
        where: { status: "OPEN" },
        include: { user: { select: creatorSelect } },
        orderBy: { limitProb: "desc" },
      },
      bookmarks: { where: { userId: viewerId ?? "__none__" }, select: { userId: true } },
      priceAlerts: { where: { userId: viewerId ?? "__none__", active: true }, select: { id: true } },
      pollVotes: { select: { userId: true, answerId: true } },
      updates: { orderBy: { createdAt: "desc" } },
      disputes: { include: { user: { select: creatorSelect } }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!market) return null;
  const card = toCard(market);
  const positions = market.positions;
  const byId = new Map(market.comments.map((comment) => [comment.id, comment]));
  const rootOf = (id: string) => {
    let current = byId.get(id);
    const seen = new Set<string>();
    while (current?.parentId && !seen.has(current.id)) {
      seen.add(current.id);
      const parent = byId.get(current.parentId);
      if (!parent) break;
      current = parent;
    }
    return current?.id ?? id;
  };
  const views = new Map<string, CommentView>();
  for (const comment of market.comments) {
    views.set(comment.id, {
      id: comment.id,
      body: comment.deleted ? "" : comment.body,
      createdAt: comment.createdAt.toISOString(),
      editedAt: comment.editedAt?.toISOString() ?? null,
      deleted: comment.deleted,
      likes: comment.likes.length,
      liked: viewerId ? comment.likes.some((like) => like.userId === viewerId) : false,
      mine: comment.userId === viewerId,
      user: comment.user,
      badge: badgeFor(card.type, positions, card.answers, comment.userId),
      tradeNote: tradeNoteFor(comment.userId, market.trades, market.limitOrders, card.type),
      isCreator: comment.userId === market.creatorId,
      replies: [],
    });
  }
  const roots: CommentView[] = [];
  for (const comment of market.comments) {
    const view = views.get(comment.id)!;
    if (!comment.parentId) {
      roots.push(view);
      continue;
    }
    const root = views.get(rootOf(comment.id));
    if (root && root.id !== view.id) root.replies.push(view);
    else roots.push(view);
  }

  const holders = positions
    .flatMap((position) => {
      if (card.type === "BINARY" || card.type === "SCALAR") {
        const rows = [];
        if (position.sharesYes > 0.01) {
          rows.push({ user: position.user, side: card.type === "SCALAR" ? "Higher" : "YES", shares: position.sharesYes, answerId: "" });
        }
        if (position.sharesNo > 0.01) {
          rows.push({ user: position.user, side: card.type === "SCALAR" ? "Lower" : "NO", shares: position.sharesNo, answerId: "" });
        }
        return rows;
      }
      if (card.type === "INDEPENDENT") {
        const answer = card.answers.find((item) => item.id === position.answerId);
        const rows = [];
        if (position.sharesYes > 0.01) {
          rows.push({ user: position.user, side: `${answer?.text ?? "Answer"} YES`, shares: position.sharesYes, answerId: position.answerId });
        }
        if (position.sharesNo > 0.01) {
          rows.push({ user: position.user, side: `${answer?.text ?? "Answer"} NO`, shares: position.sharesNo, answerId: position.answerId });
        }
        return rows;
      }
      if (position.shares <= 0.01) return [];
      const answer = card.answers.find((item) => item.id === position.answerId);
      return [{ user: position.user, side: answer?.text ?? "Yes", shares: position.shares, answerId: position.answerId }];
    })
    .sort((a, b) => b.shares - a.shares);

  const mine = viewerId ? positions.filter((position) => position.userId === viewerId) : [];
  const authored = await prisma.market.findMany({
    where: { creatorId: market.creatorId },
    orderBy: { createdAt: "desc" },
    select: { slug: true, question: true, resolution: true },
  });
  const creatorRecord = {
    created: authored.length,
    resolved: authored.filter((item) => item.resolution).length,
    recent: authored
      .filter((item) => item.resolution)
      .slice(0, 4)
      .map((item) => ({ slug: item.slug, question: item.question, resolution: item.resolution ?? "" })),
  };

  return {
    ...card,
    id: market.id,
    description: market.description,
    poolYes: market.poolYes,
    poolNo: market.poolNo,
    p: market.p,
    ante: market.ante,
    pot: market.pot,
    liquidity: market.liquidity,
    creatorBlocked: market.creatorBlocked,
    creatorId: market.creatorId,
    related: await getRelated(market.topic, market.slug),
    resolvedAt: market.resolvedAt?.toISOString() ?? null,
    resolutionNote: market.resolutionNote,
    updates: market.updates.map((update) => ({
      id: update.id,
      kind: update.kind,
      body: update.body,
      createdAt: update.createdAt.toISOString(),
    })),
    bookmarked: market.bookmarks.length > 0,
    hasAlert: market.priceAlerts.length > 0,
    holdings: mine.map((position) => ({
      answerId: position.answerId,
      sharesYes: position.sharesYes,
      sharesNo: position.sharesNo,
      shares: position.shares,
      costBasisYes: position.costBasisYes,
      costBasisNo: position.costBasisNo,
      invested: position.invested,
    })),
    points: market.points.map((point) => ({
      t: point.createdAt.getTime(),
      p: point.probability,
      snapshot: safeSnapshot(point.snapshot),
    })),
    comments: roots,
    trades: market.trades.map((trade) => ({
      id: trade.id,
      user: trade.user,
      outcome: trade.outcome,
      side: trade.side,
      amount: trade.amount,
      shares: trade.shares,
      probBefore: trade.probBefore,
      probAfter: trade.probAfter,
      createdAt: trade.createdAt.toISOString(),
    })),
    holders,
    limitOrders: market.limitOrders.map((order) => ({
      id: order.id,
      user: order.user,
      outcome: order.outcome,
      limitProb: order.limitProb,
      remaining: order.remaining,
      mine: order.userId === viewerId,
    })),
    orderBook: aggregateOrderBook(
      market.limitOrders.map((order) => ({
        outcome: market.type === "INDEPENDENT" && order.answerId ? `${order.answerId}:${order.outcome}` : order.outcome,
        limitProb: order.limitProb,
        remaining: order.remaining,
      })),
      market.type === "INDEPENDENT" ? market.answers[0]?.id : undefined,
    ),
    answerBooks: market.type === "INDEPENDENT"
      ? aggregateAnswerBooks(
          market.limitOrders.map((order) => ({
            outcome: order.answerId ? `${order.answerId}:${order.outcome}` : order.outcome,
            limitProb: order.limitProb,
            remaining: order.remaining,
          })),
          market.answers.map((answer) => answer.id),
        )
      : undefined,
    myVote: market.pollVotes.find((vote) => vote.userId === viewerId)?.answerId ?? null,
    creatorRecord,
    disputes: market.disputes.map((dispute) => ({
      id: dispute.id,
      body: dispute.body,
      createdAt: dispute.createdAt.toISOString(),
      user: dispute.user,
    })),
  };
}

function stakeLabel(amount: number) {
  const rounded = Math.round(amount);
  return Math.abs(amount - rounded) < 0.05 ? String(rounded) : formatTp(amount);
}

function tradeNoteFor(
  userId: string,
  trades: { userId: string; side: string; outcome: string; amount: number; createdAt: Date }[],
  orders: { userId: string; outcome: string; limitProb: number; remaining: number; createdAt: Date }[],
  marketType: string,
) {
  const trade = trades.find((item) => item.userId === userId && item.side !== "SUBSIDY");
  const order = orders.find((item) => item.userId === userId && item.remaining > 0);
  const tradeFirst = trade && (!order || trade.createdAt.getTime() >= order.createdAt.getTime());
  if (trade && tradeFirst) {
    const verb = trade.side === "BUY" ? "bought" : "sold";
    return `${verb} ${stakeLabel(trade.amount)} TP ${tradeOutcomeLabel(marketType, trade.outcome)}`;
  }
  if (order) return `opened a ${stakeLabel(order.remaining)} TP ${tradeOutcomeLabel(marketType, order.outcome)} at ${formatPercent(order.limitProb)} order`;
  return null;
}

export async function getRelated(topic: string, slug: string): Promise<MarketCard[]> {
  const markets = await prisma.market.findMany({
    where: { topic, slug: { not: slug }, resolution: null },
    include: marketInclude,
    orderBy: { volume: "desc" },
    take: 8,
  });
  return relatedMarkets({ slug, topic }, markets.map(toCard), 4);
}

function safeSnapshot(raw: string): Record<string, number> {
  try {
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

type PositionWithMarket = {
  answerId: string;
  sharesYes: number;
  sharesNo: number;
  shares: number;
  costBasisYes: number;
  costBasisNo: number;
  realizedPnl: number;
  payout: number;
  market: MarketRecord & {
    poolYes: number;
    poolNo: number;
    p: number;
    resolution: string | null;
  };
};

function positionRows(positions: PositionWithMarket[]): { open: PositionRow[]; settled: PositionRow[] } {
  const open: PositionRow[] = [];
  const settled: PositionRow[] = [];
  for (const position of positions) {
    const market = position.market;
    const cardBase = {
      slug: market.slug,
      question: market.question,
      topic: market.topic,
      type: asType(market.type),
      resolved: Boolean(market.resolution),
    };
    const answers = [...market.answers].sort((a, b) => a.sortIndex - b.sortIndex);
    if (cardBase.type === "BINARY" || cardBase.type === "SCALAR") {
      const pool = { yes: market.poolYes, no: market.poolNo, p: market.p };
      if (position.sharesYes > 0.01 && !market.resolution) {
        const mark = quoteBinarySell(pool, "YES", position.sharesYes);
        open.push({
          ...cardBase,
          side: cardBase.type === "SCALAR" ? "Higher" : "YES",
          outcome: "YES",
          answerId: "",
          shares: position.sharesYes,
          mark,
          cost: position.costBasisYes,
          pnl: mark - position.costBasisYes,
        });
      }
      if (position.sharesNo > 0.01 && !market.resolution) {
        const mark = quoteBinarySell(pool, "NO", position.sharesNo);
        open.push({
          ...cardBase,
          side: cardBase.type === "SCALAR" ? "Lower" : "NO",
          outcome: "NO",
          answerId: "",
          shares: position.sharesNo,
          mark,
          cost: position.costBasisNo,
          pnl: mark - position.costBasisNo,
        });
      }
    } else if (cardBase.type === "INDEPENDENT" && !market.resolution) {
      const answer = answers.find((item) => item.id === position.answerId);
      if (position.sharesYes > 0.01) {
        open.push({
          ...cardBase,
          side: `${answer?.text ?? "Answer"} YES`,
          outcome: "YES",
          answerId: position.answerId,
          shares: position.sharesYes,
          mark: position.sharesYes * (answer?.probability ?? 0),
          cost: position.costBasisYes,
          pnl: position.sharesYes * (answer?.probability ?? 0) - position.costBasisYes,
        });
      }
      if (position.sharesNo > 0.01) {
        open.push({
          ...cardBase,
          side: `${answer?.text ?? "Answer"} NO`,
          outcome: "NO",
          answerId: position.answerId,
          shares: position.sharesNo,
          mark: position.sharesNo * (1 - (answer?.probability ?? 0)),
          cost: position.costBasisNo,
          pnl: position.sharesNo * (1 - (answer?.probability ?? 0)) - position.costBasisNo,
        });
      }
    } else if (position.shares > 0.01 && !market.resolution) {
      const index = answers.findIndex((answer) => answer.id === position.answerId);
      const mark = index < 0 ? 0 : quoteMultiSell({ pools: answers.map((answer) => answer.pool) }, index, position.shares);
      open.push({
        ...cardBase,
        side: answers[index]?.text ?? "Yes",
        outcome: null,
        answerId: position.answerId,
        shares: position.shares,
        mark,
        cost: position.costBasisYes,
        pnl: mark - position.costBasisYes,
      });
    }
    if (market.resolution && (Math.abs(position.realizedPnl) > 0.01 || position.payout > 0.01)) {
      const answer = answers.find((item) => item.id === position.answerId);
      settled.push({
        ...cardBase,
        side: cardBase.type === "BINARY" ? (position.payout > 0 ? "Paid" : "Settled") : (answer?.text ?? "Settled"),
        outcome: null,
        answerId: position.answerId,
        shares: 0,
        mark: position.payout,
        cost: 0,
        pnl: position.realizedPnl,
      });
    }
  }
  open.sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl));
  return { open, settled };
}

export async function getPortfolio(userId: string, viewerId?: string | null): Promise<PortfolioData | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      name: true,
      bio: true,
      avatarColor: true,
      balance: true,
      startingBalance: true,
      createdAt: true,
    },
  });
  if (!user) return null;
  return buildPortfolio(user, viewerId);
}

export async function getProfile(username: string, viewerId?: string | null): Promise<PortfolioData | null> {
  const user = await prisma.user.findUnique({
    where: { username },
    select: {
      id: true,
      username: true,
      name: true,
      bio: true,
      avatarColor: true,
      balance: true,
      startingBalance: true,
      createdAt: true,
    },
  });
  if (!user) return null;
  return buildPortfolio(user, viewerId);
}

async function buildPortfolio(
  user: {
    id: string;
    username: string;
    name: string;
    bio: string;
    avatarColor: string;
    balance: number;
    startingBalance: number;
    createdAt: Date;
  },
  viewerId?: string | null,
): Promise<PortfolioData> {
  const isOwn = viewerId === user.id;
  const [positions, trades, created, bookmarks, volumeAgg, worthPoints, followers, following, viewerFollow] = await Promise.all([
    prisma.position.findMany({
      where: { userId: user.id },
      include: { market: { include: marketInclude } },
    }),
    prisma.trade.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { market: { select: { slug: true, question: true } } },
    }),
    prisma.market.findMany({
      where: { creatorId: user.id },
      include: marketInclude,
      orderBy: { createdAt: "desc" },
    }),
    isOwn
      ? prisma.bookmark.findMany({
          where: { userId: user.id },
          include: { market: { include: marketInclude } },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
    prisma.trade.aggregate({
      where: { userId: user.id, side: { in: ["BUY", "SELL"] } },
      _sum: { amount: true },
    }),
    prisma.worthPoint.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 240,
    }),
    prisma.follow.count({ where: { followingId: user.id } }),
    prisma.follow.count({ where: { followerId: user.id } }),
    viewerId && viewerId !== user.id
      ? prisma.follow.findUnique({ where: { followerId_followingId: { followerId: viewerId, followingId: user.id } } })
      : Promise.resolve(null),
  ]);

  const shaped = positions.map((position) => ({
    ...position,
    market: {
      ...position.market,
      creator: position.market.creator,
    },
  }));
  const { open, settled } = positionRows(shaped);
  const positionValue = open.reduce((sum, row) => sum + row.mark, 0);
  const cash = user.balance;
  const netWorth = cash + positionValue;
  const history: TradeHistoryRow[] = trades.map((trade) => ({
    id: trade.id,
    slug: trade.market.slug,
    question: trade.market.question,
    outcome: trade.outcome,
    side: trade.side,
    amount: trade.amount,
    shares: trade.shares,
    probBefore: trade.probBefore,
    probAfter: trade.probAfter,
    createdAt: trade.createdAt.toISOString(),
  }));

  const calibration = await calibrationFor(user.id);

  return {
    user: {
      username: user.username,
      name: user.name,
      avatarColor: user.avatarColor,
      bio: user.bio,
      createdAt: user.createdAt.toISOString(),
      balance: cash,
      startingBalance: user.startingBalance,
    },
    isOwn,
    followers,
    following,
    viewerFollows: Boolean(viewerFollow),
    calibration,
    netWorth,
    cash,
    positionValue,
    profit: netWorth - user.startingBalance,
    volume: volumeAgg._sum.amount ?? 0,
    positions: open,
    settled,
    trades: history,
    created: created.map(toCard),
    saved: bookmarks.map((bookmark) => toCard(bookmark.market)),
    worth: [
      ...[...worthPoints].reverse().map((point) => ({ t: point.createdAt.getTime(), worth: point.worth })),
      { t: Date.now(), worth: netWorth },
    ],
  };
}

export async function getLeaderboard(
  window: "all" | "week" | "month",
  metric: "profit" | "volume" | "creators" | "calibration",
): Promise<LeaderRow[]> {
  const since =
    window === "week" ? new Date(Date.now() - 7 * 86_400_000) : window === "month" ? new Date(Date.now() - 30 * 86_400_000) : null;
  const users = await prisma.user.findMany({
    select: { id: true, username: true, name: true, avatarColor: true, isBot: true, balance: true, startingBalance: true },
  });
  const volumeGroups = await prisma.trade.groupBy({
    by: ["userId"],
    where: { side: { in: ["BUY", "SELL"] }, ...(since ? { createdAt: { gte: since } } : {}) },
    _sum: { amount: true },
  });
  const volumeOf = new Map(volumeGroups.map((group) => [group.userId, group._sum.amount ?? 0]));

  let profitOf = new Map<string, number>();
  if (window === "all") {
    const positions = await prisma.position.findMany({ include: { market: { include: { answers: true } } } });
    const byUser = new Map<string, typeof positions>();
    for (const position of positions) {
      const list = byUser.get(position.userId) ?? [];
      list.push(position);
      byUser.set(position.userId, list);
    }
    profitOf = new Map(
      users.map((user) => {
        const rows = positionRows((byUser.get(user.id) ?? []) as unknown as PositionWithMarket[]);
        const marks = rows.open.reduce((sum, row) => sum + row.mark, 0);
        return [user.id, user.balance + marks - user.startingBalance];
      }),
    );
  } else {
    const groups = await prisma.pnlEntry.groupBy({
      by: ["userId"],
      where: since ? { createdAt: { gte: since } } : undefined,
      _sum: { amount: true },
    });
    profitOf = new Map(groups.map((group) => [group.userId, group._sum.amount ?? 0]));
  }

  if (metric === "creators") {
    const created = await prisma.market.findMany({ select: { creatorId: true, volume: true, createdAt: true } });
    const scoreOf = new Map<string, number>();
    for (const market of created) {
      if (since && market.createdAt < since) continue;
      scoreOf.set(market.creatorId, (scoreOf.get(market.creatorId) ?? 0) + market.volume);
    }
    return users
      .map((user) => ({
        user: { username: user.username, name: user.name, avatarColor: user.avatarColor, isBot: user.isBot },
        profit: profitOf.get(user.id) ?? 0,
        volume: volumeOf.get(user.id) ?? 0,
        score: scoreOf.get(user.id) ?? 0,
      }))
      .filter((row) => (row.score ?? 0) > 0)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 25)
      .map((row, index) => ({ ...row, rank: index + 1 }));
  }

  if (metric === "calibration") {
    const markets = await prisma.market.findMany({
      where: { resolution: { in: ["YES", "NO"] } },
      select: { id: true, resolution: true },
    });
    const outcome = new Map(markets.map((market) => [market.id, market.resolution === "YES" ? 1 : 0]));
    const trades = await prisma.trade.findMany({
      where: { marketId: { in: [...outcome.keys()] }, side: { in: ["BUY", "SELL"] } },
      orderBy: { createdAt: "asc" },
      select: { userId: true, marketId: true, probAfter: true },
    });
    const last = new Map<string, { userId: string; forecast: number; outcome: number }>();
    for (const trade of trades) {
      last.set(`${trade.userId}:${trade.marketId}`, {
        userId: trade.userId,
        forecast: trade.probAfter,
        outcome: outcome.get(trade.marketId) ?? 0,
      });
    }
    const grouped = new Map<string, { forecast: number; outcome: number }[]>();
    for (const row of last.values()) {
      const list = grouped.get(row.userId) ?? [];
      list.push(row);
      grouped.set(row.userId, list);
    }
    return users
      .map((user) => ({
        user: { username: user.username, name: user.name, avatarColor: user.avatarColor, isBot: user.isBot },
        profit: profitOf.get(user.id) ?? 0,
        volume: volumeOf.get(user.id) ?? 0,
        score: brierScore(grouped.get(user.id) ?? []),
      }))
      .filter((row) => row.score !== null)
      .sort((a, b) => (a.score ?? 1) - (b.score ?? 1))
      .slice(0, 25)
      .map((row, index) => ({ ...row, rank: index + 1 }));
  }

  const rows = users
    .map((user) => ({
      user: { username: user.username, name: user.name, avatarColor: user.avatarColor, isBot: user.isBot },
      profit: profitOf.get(user.id) ?? 0,
      volume: volumeOf.get(user.id) ?? 0,
      score: null as number | null,
    }))
    .filter((row) => Math.abs(row.profit) > 0.01 || row.volume > 0.01)
    .sort((a, b) => (metric === "volume" ? b.volume - a.volume : b.profit - a.profit))
    .slice(0, 25)
    .map((row, index) => ({ ...row, rank: index + 1 }));
  return rows;
}

async function calibrationFor(userId: string) {
  const trades = await prisma.trade.findMany({
    where: { userId, side: { in: ["BUY", "SELL"] }, market: { resolution: { in: ["YES", "NO"] } } },
    orderBy: { createdAt: "asc" },
    select: { marketId: true, probAfter: true, market: { select: { resolution: true } } },
  });
  const last = new Map<string, { forecast: number; outcome: number }>();
  for (const trade of trades) {
    last.set(trade.marketId, { forecast: trade.probAfter, outcome: trade.market.resolution === "YES" ? 1 : 0 });
  }
  const points = [...last.values()];
  return { score: brierScore(points), points };
}

export async function getHomeRail(): Promise<{ movers: MarketCard[]; trades: RailTrade[] }> {
  const markets = await getFeed({});
  const movers = markets
    .filter((market) => !market.resolution && market.change24h !== null && Math.abs(market.change24h) >= 0.005)
    .sort((a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0))
    .slice(0, 5);
  const trades = await prisma.trade.findMany({
    orderBy: { createdAt: "desc" },
    take: 8,
    include: {
      user: { select: creatorSelect },
      market: { select: { slug: true, question: true } },
    },
  });
  return {
    movers,
    trades: trades.map((trade) => ({
      id: trade.id,
      username: trade.user.username,
      name: trade.user.name,
      avatarColor: trade.user.avatarColor,
      slug: trade.market.slug,
      question: trade.market.question,
      side: trade.side,
      outcome: trade.outcome,
      amount: trade.amount,
      createdAt: trade.createdAt.toISOString(),
    })),
  };
}

export async function getNotifications(userId: string): Promise<NotificationView[]> {
  const rows = await prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 80,
  });
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    href: row.href,
    read: row.read,
    createdAt: row.createdAt.toISOString(),
  }));
}
