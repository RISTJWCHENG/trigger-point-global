import type { Prisma } from "@prisma/client";
import { randomBytes } from "crypto";
import { MAX_STAKE, MIN_ANTE, MIN_BET, TOPICS } from "./constants";
import { prisma } from "./db";
import { TradeError } from "./errors";
import { slugify, uid } from "./format";
import {
  buy,
  createBinaryMarket,
  createIndependentMarket,
  createMultiMarket,
  createScalarMarket,
  resolveMarket,
  sell,
  type LedgerMarket,
  type ResolveInput,
  type Wallet,
} from "./ledger";
import { formatScalarNote, parseScalarNote, scalarLongProb } from "./scalar";
import { binaryProbability, quoteBinarySell, quoteMultiSell } from "./cpmm";
import { subsidizeBinary, subsidizeMulti } from "./liquidity";
import { fillAnswerLimitOrders, fillLimitOrders, type LimitOrderState } from "./limits";
import { tallyPoll } from "./polls";
import { alertCrossed } from "./brief";
import { nextStreak, shouldAlertSaver, utcDay } from "./desk";
import { wantsNotification } from "./errors";
import { disputeWindowOpen, marketPhase } from "./lifecycle";

type Tx = Prisma.TransactionClient;

type DbMarket = Prisma.MarketGetPayload<{ include: { answers: true; positions: true } }>;

function toLedger(market: DbMarket): LedgerMarket {
  const answers = [...market.answers].sort((a, b) => a.sortIndex - b.sortIndex);
  return {
    id: market.id,
    type:
      market.type === "MULTIPLE" || market.type === "NUMERIC"
        ? "MULTIPLE"
        : market.type === "INDEPENDENT"
          ? "INDEPENDENT"
          : market.type === "SCALAR"
            ? "SCALAR"
            : "BINARY",
    poolYes: market.poolYes,
    poolNo: market.poolNo,
    p: market.p,
    probability: market.probability,
    pot: market.pot,
    ante: market.ante,
    volume: market.volume,
    traderIds: [],
    resolution: market.resolution,
    resolutionProb: market.resolutionProb,
    answers: answers.map((answer) => ({
      id: answer.id,
      text: answer.text,
      pool: answer.pool,
      probability: answer.probability,
    })),
    scalar: market.type === "SCALAR" ? parseScalarNote(market.resolutionNote) : null,
    positions: market.positions.map((position) => ({
      userId: position.userId,
      answerId: position.answerId,
      sharesYes: position.sharesYes,
      sharesNo: position.sharesNo,
      shares: position.shares,
      invested: position.invested,
      costBasisYes: position.costBasisYes,
      costBasisNo: position.costBasisNo,
      realizedPnl: position.realizedPnl,
      payout: position.payout,
    })),
  };
}

async function saveMarketState(tx: Tx, market: LedgerMarket, traderDelta: number) {
  await tx.market.update({
    where: { id: market.id },
    data: {
      poolYes: market.poolYes,
      poolNo: market.poolNo,
      p: market.p,
      probability: market.probability,
      pot: market.pot,
      volume: market.volume,
      traderCount: { increment: traderDelta },
      resolution: market.resolution,
      resolutionProb: market.resolutionProb,
      resolvedAt: market.resolution ? new Date() : null,
    },
  });
  for (const answer of market.answers) {
    await tx.answer.update({
      where: { id: answer.id },
      data: { pool: answer.pool, probability: answer.probability },
    });
  }
}

async function savePosition(tx: Tx, market: LedgerMarket, userId: string, answerId: string) {
  const position = market.positions.find((item) => item.userId === userId && item.answerId === answerId);
  if (!position) return;
  await tx.position.upsert({
    where: { userId_marketId_answerId: { userId, marketId: market.id, answerId } },
    create: { id: uid("pos"), marketId: market.id, ...position },
    update: {
      sharesYes: position.sharesYes,
      sharesNo: position.sharesNo,
      shares: position.shares,
      invested: position.invested,
      costBasisYes: position.costBasisYes,
      costBasisNo: position.costBasisNo,
      realizedPnl: position.realizedPnl,
      payout: position.payout,
    },
  });
}

function topicName(topic: string) {
  const found = TOPICS.find((item) => item.id === topic || item.label.toLowerCase() === topic.toLowerCase());
  if (!found || found.id === "all") throw new TradeError("Choose a topic");
  return found.label;
}

async function uniqueSlug(tx: Tx, question: string) {
  const base = slugify(question);
  const taken = await tx.market.findUnique({ where: { slug: base }, select: { id: true } });
  if (!taken) return base;
  return `${base}-${uid().slice(0, 4)}`;
}

export async function createMarket(input: {
  creatorId: string;
  question: string;
  description: string;
  type: "BINARY" | "MULTIPLE" | "POLL" | "NUMERIC" | "INDEPENDENT" | "SCALAR";
  scalar?: { low: number; high: number; estimate: number; unit?: string; label?: string };
  topic: string;
  closeAt: Date;
  ante: number;
  probability?: number;
  answers?: { text: string; probability?: number }[];
  creatorBlocked?: boolean;
  allowDuplicate?: boolean;
}) {
  const question = input.question.trim().replace(/[ \t]+/g, " ");
  const description = input.description.trim();
  if (question.length < 10 || question.length > 180) {
    throw new TradeError("Questions need between 10 and 180 characters");
  }
  if (description.length < 20 || description.length > 4000) {
    throw new TradeError("Add resolution criteria of at least 20 characters");
  }
  if (!(input.closeAt instanceof Date) || Number.isNaN(input.closeAt.getTime())) {
    throw new TradeError("Choose a close date");
  }
  if (input.closeAt.getTime() < Date.now() + 60 * 60 * 1000) {
    throw new TradeError("Close the market at least an hour from now");
  }
  const isPoll = input.type === "POLL";
  if (!isPoll && (!Number.isFinite(input.ante) || input.ante < MIN_ANTE)) {
    throw new TradeError(`Liquidity ante must be at least ${MIN_ANTE} TP`);
  }
  const topic = topicName(input.topic);
  if (!input.allowDuplicate) {
    const existing = await prisma.market.findMany({ select: { question: true, slug: true } });
    const hit = existing.find((market) => market.question.trim().toLowerCase() === question.toLowerCase());
    if (hit) throw new TradeError(`A market already asks “${hit.question}”. Confirm to publish a duplicate.`, 409, "duplicate_title");
  }

  return prisma.$transaction(async (tx) => {
    const creator = await tx.user.findUnique({ where: { id: input.creatorId } });
    if (!creator) throw new TradeError("Sign in required", 401);
    if (!isPoll && creator.balance + 1e-8 < input.ante) throw new TradeError("Not enough TP for that ante");

    const id = uid("mkt");
    let ledger: LedgerMarket | null = null;
    let answerRows: { id: string; text: string; sortIndex: number; pool: number; probability: number }[] = [];
    if (isPoll) {
      const answers = (input.answers ?? []).map((answer) => answer.text.trim()).filter(Boolean);
      if (answers.length < 2) throw new TradeError("Add at least two choices");
      answerRows = answers.map((text, index) => ({
        id: uid("ans"),
        text,
        sortIndex: index,
        pool: 0,
        probability: 0,
      }));
    } else if (input.type === "INDEPENDENT") {
      const answers = (input.answers ?? []).map((answer) => ({ text: answer.text.trim(), probability: answer.probability }));
      if (answers.length < 2) throw new TradeError("Add at least two answers");
      if (answers.some((answer) => answer.text.length < 1 || answer.text.length > 80)) {
        throw new TradeError("Each answer needs 1–80 characters");
      }
      const withIds = answers.map((answer) => ({ ...answer, id: uid("ans") }));
      ledger = createIndependentMarket(id, input.ante, withIds);
      answerRows = ledger.answers.map((answer, index) => ({
        id: answer.id,
        text: answer.text,
        sortIndex: index,
        pool: answer.pool,
        probability: answer.probability,
      }));
    } else if (input.type === "SCALAR") {
      const low = Number(input.scalar?.low);
      const high = Number(input.scalar?.high);
      const estimate = Number(input.scalar?.estimate);
      if (!Number.isFinite(low) || !Number.isFinite(high) || !(high > low)) {
        throw new TradeError("A scalar market needs a low bound below a high bound");
      }
      if (!Number.isFinite(estimate) || estimate <= low || estimate >= high) {
        throw new TradeError("The opening estimate must sit inside the range");
      }
      ledger = createScalarMarket(
        id,
        input.ante,
        { low, high, unit: (input.scalar?.unit ?? "").slice(0, 16), label: (input.scalar?.label ?? "Value").slice(0, 40) },
        estimate,
      );
    } else if (input.type === "MULTIPLE" || input.type === "NUMERIC") {
      const answers = (input.answers ?? []).map((answer) => ({ text: answer.text.trim(), probability: answer.probability }));
      if (answers.length < 2) throw new TradeError("Add at least two answers");
      if (answers.some((answer) => answer.text.length < 1 || answer.text.length > 80)) {
        throw new TradeError("Each answer needs 1–80 characters");
      }
      const withIds = answers.map((answer) => ({ ...answer, id: uid("ans") }));
      ledger = createMultiMarket(id, input.ante, withIds);
      answerRows = ledger.answers.map((answer, index) => ({
        id: answer.id,
        text: answer.text,
        sortIndex: index,
        pool: answer.pool,
        probability: answer.probability,
      }));
    } else {
      const probability = input.probability ?? 0.5;
      if (probability < 0.01 || probability > 0.99) throw new TradeError("Initial probability must be between 1% and 99%");
      ledger = createBinaryMarket(id, input.ante, probability);
    }

    const slug = await uniqueSlug(tx, question);
    if (!isPoll) {
      await tx.user.update({ where: { id: creator.id }, data: { balance: creator.balance - input.ante } });
    }
    await tx.market.create({
      data: {
        id,
        slug,
        question,
        description,
        type: input.type,
        topic,
        closeAt: input.closeAt,
        createdAt: new Date(),
        poolYes: ledger?.poolYes ?? 0,
        poolNo: ledger?.poolNo ?? 0,
        p: ledger?.p ?? 0.5,
        probability: ledger?.probability ?? 0,
        pot: ledger?.pot ?? 0,
        ante: isPoll ? 0 : input.ante,
        liquidity: isPoll ? 0 : input.ante,
        creatorBlocked: Boolean(input.creatorBlocked) && !isPoll,
        volume: 0,
        traderCount: 0,
        creatorId: creator.id,
        resolutionNote:
          input.type === "SCALAR" && ledger?.scalar
            ? formatScalarNote(ledger.scalar)
            : "",
      },
    });
    if (answerRows.length) {
      await tx.answer.createMany({ data: answerRows.map((answer) => ({ ...answer, marketId: id })) });
    }
    if (ledger) {
      await tx.probPoint.create({
        data: {
          id: uid("pt"),
          marketId: id,
          probability:
            input.type === "SCALAR" && ledger.scalar
              ? scalarLongProb(ledger.probability, ledger.scalar.low, ledger.scalar.high)
              : ledger.probability,
          snapshot:
            input.type === "BINARY" || input.type === "SCALAR"
              ? JSON.stringify({ YES: input.type === "SCALAR" && ledger.scalar ? scalarLongProb(ledger.probability, ledger.scalar.low, ledger.scalar.high) : ledger.probability })
              : JSON.stringify(Object.fromEntries(answerRows.map((answer) => [answer.id, answer.probability]))),
          createdAt: new Date(),
        },
      });
    }
    return { slug, id };
  });
}

function assertStake(amount: number, label = "Amount") {
  if (!Number.isFinite(amount) || amount < MIN_BET) throw new TradeError(`${label} must be at least ${MIN_BET} TP`);
  if (amount > MAX_STAKE) throw new TradeError(`${label} cannot exceed ${MAX_STAKE.toLocaleString("en-US")} TP`);
}

function assertCanTrade(userId: string, market: { creatorId: string; creatorBlocked: boolean; type: string }) {
  if (market.type === "POLL") throw new TradeError("Polls take votes, not trades");
  if (market.creatorBlocked && userId === market.creatorId) {
    throw new TradeError("The creator has blocked themselves from betting in this market");
  }
}

async function loadOpen(tx: Tx, slug: string) {
  const dbMarket = await tx.market.findUnique({
    where: { slug },
    include: { answers: true, positions: true },
  });
  if (!dbMarket) throw new TradeError("Market not found", 404);
  if (dbMarket.resolution) throw new TradeError("This market is already resolved");
  if (marketPhase(dbMarket.closeAt, dbMarket.resolution) === "awaiting") {
    throw new TradeError("This market is closed and awaiting resolution");
  }
  return dbMarket;
}

export async function placeBet(
  userId: string,
  slug: string,
  input: { amount: number; outcome?: "YES" | "NO"; answerId?: string },
) {
  assertStake(input.amount, "A bet");
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new TradeError("Sign in required", 401);
    const dbMarket = await loadOpen(tx, slug);
    assertCanTrade(userId, dbMarket);
    const market = toLedger(dbMarket);
    const wallet: Wallet = { id: user.id, balance: user.balance };
    const prior = await tx.trade.findFirst({ where: { marketId: market.id, userId }, select: { id: true } });
    const fill = buy(market, wallet, input);
    await tx.user.update({ where: { id: user.id }, data: { balance: wallet.balance } });
    await saveMarketState(tx, market, prior ? 0 : 1);
    await savePosition(tx, market, user.id, fill.answerId);
    const createdAt = new Date();
    await tx.trade.create({
      data: {
        id: uid("trd"),
        userId,
        marketId: market.id,
        answerId: fill.answerId,
        outcome: fill.outcome,
        side: "BUY",
        amount: fill.amount,
        shares: fill.shares,
        probBefore: fill.probBefore,
        probAfter: fill.probAfter,
        createdAt,
      },
    });
    await tx.probPoint.create({
      data: {
        id: uid("pt"),
        marketId: market.id,
        probability: fill.probAfter,
        snapshot: fill.snapshot,
        createdAt,
      },
    });
    await pushNote(tx, {
      data: {
        id: uid("ntf"),
        userId,
        type: "TRADE",
        title: "Trade filled",
        body: `Bought ${fill.shares.toFixed(1)} ${fill.outcome} for ${fill.amount.toFixed(2)} TP.`,
        href: `/market/${dbMarket.slug}`,
        createdAt,
      },
    });
    await matchLimits(tx, market, dbMarket.slug);
    await snapshotWorth(tx, userId);
    await recordStreak(tx, userId);
    await notifySavers(tx, dbMarket.id, dbMarket.slug, dbMarket.question, fill.probBefore, fill.probAfter, userId);
    await fireAlerts(tx, dbMarket.id, dbMarket.slug, dbMarket.question, fill.probBefore, fill.probAfter);
    return {
      shares: fill.shares,
      amount: fill.amount,
      outcome: fill.outcome,
      probBefore: fill.probBefore,
      probAfter: fill.probAfter,
      balance: wallet.balance,
    };
  });
}

export async function sellShares(
  userId: string,
  slug: string,
  input: { shares: number; outcome?: "YES" | "NO"; answerId?: string },
) {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new TradeError("Sign in required", 401);
    const dbMarket = await loadOpen(tx, slug);
    assertCanTrade(userId, dbMarket);
    const market = toLedger(dbMarket);
    const wallet: Wallet = { id: user.id, balance: user.balance };
    const fill = sell(market, wallet, input);
    await tx.user.update({ where: { id: user.id }, data: { balance: wallet.balance } });
    await saveMarketState(tx, market, 0);
    await savePosition(tx, market, user.id, fill.answerId);
    const createdAt = new Date();
    await tx.trade.create({
      data: {
        id: uid("trd"),
        userId,
        marketId: market.id,
        answerId: fill.answerId,
        outcome: fill.outcome,
        side: "SELL",
        amount: fill.amount,
        shares: fill.shares,
        probBefore: fill.probBefore,
        probAfter: fill.probAfter,
        createdAt,
      },
    });
    await tx.probPoint.create({
      data: {
        id: uid("pt"),
        marketId: market.id,
        probability: fill.probAfter,
        snapshot: fill.snapshot,
        createdAt,
      },
    });
    if (Math.abs(fill.realizedPnl) > 1e-8) {
      await tx.pnlEntry.create({
        data: { id: uid("pnl"), userId, marketId: market.id, amount: fill.realizedPnl, createdAt },
      });
    }
    await pushNote(tx, {
      data: {
        id: uid("ntf"),
        userId,
        type: "TRADE",
        title: "Sale filled",
        body: `Sold ${fill.shares.toFixed(1)} ${fill.outcome} for ${fill.amount.toFixed(2)} TP.`,
        href: `/market/${dbMarket.slug}`,
        createdAt,
      },
    });
    await matchLimits(tx, market, dbMarket.slug);
    await snapshotWorth(tx, userId);
    await recordStreak(tx, userId);
    await notifySavers(tx, dbMarket.id, dbMarket.slug, dbMarket.question, fill.probBefore, fill.probAfter, userId);
    await fireAlerts(tx, dbMarket.id, dbMarket.slug, dbMarket.question, fill.probBefore, fill.probAfter);
    return {
      shares: fill.shares,
      amount: fill.amount,
      outcome: fill.outcome,
      probBefore: fill.probBefore,
      probAfter: fill.probAfter,
      realizedPnl: fill.realizedPnl,
      balance: wallet.balance,
    };
  });
}

export async function settleMarket(userId: string, slug: string, input: ResolveInput, note = "") {
  return prisma.$transaction(async (tx) => {
    const dbMarket = await tx.market.findUnique({
      where: { slug },
      include: { answers: true, positions: true },
    });
    if (!dbMarket) throw new TradeError("Market not found", 404);
    if (dbMarket.creatorId !== userId) throw new TradeError("Only the market creator can resolve it", 403);
    const openLimits = await tx.limitOrder.findMany({ where: { marketId: dbMarket.id, status: "OPEN" } });
    const ids = [...new Set([dbMarket.creatorId, ...dbMarket.positions.map((position) => position.userId), ...openLimits.map((order) => order.userId)])];
    const users = await tx.user.findMany({ where: { id: { in: ids } } });
    const wallets = new Map<string, Wallet>(users.map((user) => [user.id, { id: user.id, balance: user.balance }]));
    const market = toLedger(dbMarket);
    for (const order of openLimits) {
      const wallet = wallets.get(order.userId);
      if (!wallet || order.remaining <= 0) continue;
      wallet.balance += order.remaining;
    }
    if (openLimits.length) {
      await tx.limitOrder.updateMany({
        where: { marketId: dbMarket.id, status: "OPEN" },
        data: { status: "CANCELLED", remaining: 0 },
      });
    }
    const result = resolveMarket(market, wallets, dbMarket.creatorId, input);
    const createdAt = new Date();
    await tx.market.update({
      where: { id: market.id },
      data: {
        poolYes: market.poolYes,
        poolNo: market.poolNo,
        probability: market.probability,
        pot: 0,
        resolution: market.resolution,
        resolutionProb: market.resolutionProb,
        resolutionNote:
          dbMarket.type === "SCALAR" && parseScalarNote(dbMarket.resolutionNote)
            ? `${note.trim().slice(0, 400)} ${dbMarket.resolutionNote}`.trim()
            : note.trim().slice(0, 500),
        resolvedAt: createdAt,
      },
    });
    for (const answer of market.answers) {
      await tx.answer.update({
        where: { id: answer.id },
        data: { pool: answer.pool, probability: answer.probability },
      });
    }
    for (const position of market.positions) {
      await savePosition(tx, market, position.userId, position.answerId);
    }
    for (const user of users) {
      const wallet = wallets.get(user.id);
      if (!wallet) continue;
      await tx.user.update({ where: { id: user.id }, data: { balance: wallet.balance } });
    }
    if (result.pnl.length) {
      await tx.pnlEntry.createMany({
        data: result.pnl.map((entry) => ({
          id: uid("pnl"),
          userId: entry.userId,
          marketId: market.id,
          amount: entry.amount,
          createdAt,
        })),
      });
    }
    await tx.probPoint.create({
      data: {
        id: uid("pt"),
        marketId: market.id,
        probability: result.probability,
        snapshot:
          market.type === "BINARY" || market.type === "SCALAR"
            ? JSON.stringify({ YES: market.resolutionProb ?? result.probability })
            : JSON.stringify(Object.fromEntries(market.answers.map((answer) => [answer.id, answer.probability]))),
        createdAt,
      },
    });
    const label = describeResolution(market, dbMarket.question);
    const notified = new Set<string>();
    for (const credit of result.credits) {
      if (credit.role !== "trader" || notified.has(credit.userId)) continue;
      notified.add(credit.userId);
      await pushNote(tx, {
        data: {
          id: uid("ntf"),
          userId: credit.userId,
          type: "RESOLUTION",
          title: "Market resolved",
          body:
            credit.payout > 0.004
              ? `${label} You were paid ${credit.payout.toFixed(2)} TP.`
              : `${label} Your position paid out 0 TP.`,
          href: `/market/${slug}`,
          createdAt,
        },
      });
    }
    await pushNote(tx, {
      data: {
        id: uid("ntf"),
        userId: dbMarket.creatorId,
        type: "RESOLUTION",
        title: "You resolved a market",
        body: label,
        href: `/market/${slug}`,
        createdAt,
      },
    });
    for (const id of wallets.keys()) await snapshotWorth(tx, id);
    await notifyResolution(tx, dbMarket.id, slug, dbMarket.question);
    return { resolution: market.resolution, probability: result.probability };
  });
}

function describeResolution(market: LedgerMarket, question: string) {
  const title = `“${question}”`;
  if (market.resolution === "YES") return `${title} resolved YES.`;
  if (market.resolution === "NO") return `${title} resolved NO.`;
  if (market.resolution === "CANCEL") return `${title} was cancelled and stakes were returned.`;
  if (market.resolution === "MKT") {
    if (market.type === "MULTIPLE") return `${title} resolved to a split.`;
    return `${title} resolved at ${Math.round((market.resolutionProb ?? market.probability) * 100)}%.`;
  }
  if (market.resolution === "SCALAR") {
    return `${title} resolved at ${market.probability}${market.scalar?.unit ?? ""}.`;
  }
  if (market.resolution === "INDEPENDENT") {
    return `${title} resolved each answer on its own.`;
  }
  const answer = market.answers.find((item) => item.id === market.resolution);
  return answer ? `${title} resolved to ${answer.text}.` : `${title} resolved.`;
}

export async function addLiquidity(userId: string, slug: string, amount: number) {
  assertStake(amount, "A subsidy");
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new TradeError("Sign in required", 401);
    if (user.balance + 1e-8 < amount) throw new TradeError("Not enough TP in your balance");
    const dbMarket = await loadOpen(tx, slug);
    if (dbMarket.resolution) throw new TradeError("This market is already resolved");
    if (dbMarket.type === "POLL") throw new TradeError("Polls do not take liquidity");
    const before = dbMarket.probability;
    if (dbMarket.type === "MULTIPLE" || dbMarket.type === "NUMERIC") {
      const answers = [...dbMarket.answers].sort((a, b) => a.sortIndex - b.sortIndex);
      const pools = subsidizeMulti(
        answers.map((answer) => answer.pool),
        amount,
      );
      for (let index = 0; index < answers.length; index += 1) {
        await tx.answer.update({ where: { id: answers[index].id }, data: { pool: pools[index] } });
      }
    } else {
      const next = subsidizeBinary({ yes: dbMarket.poolYes, no: dbMarket.poolNo, p: dbMarket.p }, amount);
      await tx.market.update({
        where: { id: dbMarket.id },
        data: { poolYes: next.yes, poolNo: next.no, probability: binaryProbability(next) },
      });
    }
    await tx.market.update({
      where: { id: dbMarket.id },
      data: { pot: dbMarket.pot + amount, liquidity: { increment: amount } },
    });
    await tx.user.update({ where: { id: userId }, data: { balance: user.balance - amount } });
    const createdAt = new Date();
    await tx.trade.create({
      data: {
        id: uid("trd"),
        userId,
        marketId: dbMarket.id,
        outcome: "",
        side: "SUBSIDY",
        amount,
        shares: 0,
        probBefore: before,
        probAfter: before,
        createdAt,
      },
    });
    await snapshotWorth(tx, userId);
    return { probability: before, balance: user.balance - amount };
  });
}

export async function postComment(userId: string, slug: string, body: string, parentId?: string | null) {
  const text = body.trim();
  if (text.length < 1 || text.length > 2000) throw new TradeError("Comments need between 1 and 2000 characters");
  const market = await prisma.market.findUnique({ where: { slug }, select: { id: true, question: true, slug: true } });
  if (!market) throw new TradeError("Market not found", 404);
  let parentAuthor: string | null = null;
  if (parentId) {
    const parent = await prisma.comment.findUnique({ where: { id: parentId } });
    if (!parent || parent.marketId !== market.id) throw new TradeError("That comment is no longer available");
    if (parent.parentId) throw new TradeError("Replies stay one level deep");
    parentAuthor = parent.userId;
  }
  const comment = await prisma.comment.create({
    data: { id: uid("cmt"), marketId: market.id, userId, parentId: parentId || null, body: text, createdAt: new Date() },
  });
  if (parentAuthor && parentAuthor !== userId) {
    const author = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    await pushNote(prisma, {
      data: {
        id: uid("ntf"),
        userId: parentAuthor,
        type: "REPLY",
        title: "New reply",
        body: `${author?.name ?? "Someone"} replied to your comment on “${market.question}”.`,
        href: `/market/${market.slug}`,
        createdAt: new Date(),
      },
    });
  }
  const mentioned = [...new Set([...text.matchAll(/@([a-z0-9_]{2,20})/gi)].map((match) => match[1].toLowerCase()))];
  if (mentioned.length) {
    const people = await prisma.user.findMany({
      where: { username: { in: mentioned } },
      select: { id: true, username: true },
    });
    const author = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    for (const person of people) {
      if (person.id === userId || person.id === parentAuthor) continue;
      await pushNote(prisma, {
        data: {
          id: uid("ntf"),
          userId: person.id,
          type: "MENTION",
          title: "Mentioned you",
          body: `${author?.name ?? "Someone"} mentioned you on “${market.question}”.`,
          href: `/market/${market.slug}`,
          createdAt: new Date(),
        },
      });
    }
  }
  return { id: comment.id };
}

export async function toggleCommentLike(userId: string, commentId: string) {
  const comment = await prisma.comment.findUnique({ where: { id: commentId } });
  if (!comment || comment.deleted) throw new TradeError("That comment is no longer available", 404);
  const existing = await prisma.commentLike.findUnique({ where: { userId_commentId: { userId, commentId } } });
  if (existing) {
    await prisma.commentLike.delete({ where: { userId_commentId: { userId, commentId } } });
  } else {
    await prisma.commentLike.create({ data: { userId, commentId } });
  }
  const likes = await prisma.commentLike.count({ where: { commentId } });
  return { liked: !existing, likes };
}

export async function editComment(userId: string, commentId: string, body: string) {
  const text = body.trim();
  if (text.length < 1 || text.length > 2000) throw new TradeError("Comments need between 1 and 2000 characters");
  const comment = await prisma.comment.findUnique({ where: { id: commentId } });
  if (!comment || comment.deleted || comment.userId !== userId) throw new TradeError("That comment is no longer available", 404);
  const updated = await prisma.comment.update({ where: { id: commentId }, data: { body: text, editedAt: new Date() } });
  return { id: updated.id, editedAt: updated.editedAt?.toISOString() ?? null };
}

export async function deleteComment(userId: string, commentId: string) {
  const comment = await prisma.comment.findUnique({ where: { id: commentId } });
  if (!comment || comment.userId !== userId) throw new TradeError("That comment is no longer available", 404);
  await prisma.comment.update({ where: { id: commentId }, data: { deleted: true, body: "" } });
  return { deleted: true };
}

export async function toggleBookmark(userId: string, slug: string) {
  const market = await prisma.market.findUnique({ where: { slug }, select: { id: true } });
  if (!market) throw new TradeError("Market not found", 404);
  const existing = await prisma.bookmark.findUnique({
    where: { userId_marketId: { userId, marketId: market.id } },
  });
  if (existing) {
    await prisma.bookmark.delete({ where: { userId_marketId: { userId, marketId: market.id } } });
    return { saved: false };
  }
  await prisma.bookmark.create({ data: { userId, marketId: market.id } });
  return { saved: true };
}

export async function markNotificationsRead(userId: string, id?: string) {
  await prisma.notification.updateMany({
    where: { userId, ...(id ? { id } : {}), read: false },
    data: { read: true },
  });
}

async function matchLimits(tx: Tx, market: LedgerMarket, slug: string) {
  if (market.resolution || (market.type !== "BINARY" && market.type !== "SCALAR" && market.type !== "MULTIPLE")) return;
  const rows = await tx.limitOrder.findMany({ where: { marketId: market.id, status: "OPEN" } });
  if (!rows.length) return;
  const users = await tx.user.findMany({ where: { id: { in: rows.map((row) => row.userId) } } });
  const wallets = new Map<string, Wallet>(users.map((user) => [user.id, { id: user.id, balance: user.balance }]));
  const orders: LimitOrderState[] = rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    outcome: row.outcome,
    answerId: row.answerId || undefined,
    limitProb: row.limitProb,
    remaining: row.remaining,
    status: "OPEN",
    createdAt: row.createdAt.getTime(),
  }));
  const fills = market.type === "BINARY" || market.type === "SCALAR" ? fillLimitOrders(market, wallets, orders) : fillAnswerLimitOrders(market, wallets, orders);
  if (!fills.length) return;
  await saveMarketState(tx, market, 0);
  for (const user of users) {
    const wallet = wallets.get(user.id);
    if (!wallet) continue;
    await tx.user.update({ where: { id: user.id }, data: { balance: wallet.balance } });
  }
  for (const order of orders) {
    await tx.limitOrder.update({
      where: { id: order.id },
      data: { remaining: order.remaining, status: order.status },
    });
  }
  const saved = new Set<string>();
  const touched = new Set<string>();
  for (const fill of fills) {
    touched.add(fill.userId);
    const key = `${fill.userId}:${fill.answerId}`;
    if (saved.has(key)) continue;
    saved.add(key);
    await savePosition(tx, market, fill.userId, fill.answerId);
  }
  const createdAt = new Date();
  for (const fill of fills) {
    await tx.trade.create({
      data: {
        id: uid("trd"),
        userId: fill.userId,
        marketId: market.id,
        answerId: fill.answerId,
        outcome: fill.outcome,
        side: "BUY",
        amount: fill.amount,
        shares: fill.shares,
        probBefore: fill.probBefore,
        probAfter: fill.probAfter,
        createdAt,
      },
    });
    await tx.probPoint.create({
      data: { id: uid("pt"), marketId: market.id, probability: fill.probAfter, snapshot: fill.snapshot, createdAt },
    });
    await pushNote(tx, {
      data: {
        id: uid("ntf"),
        userId: fill.userId,
        type: "TRADE",
        title: "Limit order filled",
        body: `Bought ${fill.shares.toFixed(1)} ${fill.outcome} for ${fill.amount.toFixed(2)} TP.`,
        href: `/market/${slug}`,
        createdAt,
      },
    });
  }
  for (const userId of touched) await snapshotWorth(tx, userId);
}

export async function placeLimitOrder(
  userId: string,
  slug: string,
  input: { outcome?: "YES" | "NO"; answerId?: string; limitProb: number; amount: number },
) {
  const amount = input.amount;
  const limitProb = input.limitProb;
  assertStake(amount, "An order");
  if (!Number.isFinite(limitProb) || limitProb < 0.01 || limitProb > 0.99) {
    throw new TradeError("Limit probability must be between 1% and 99%");
  }
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new TradeError("Sign in required", 401);
    if (user.balance + 1e-8 < amount) throw new TradeError("Not enough TP in your balance");
    const dbMarket = await loadOpen(tx, slug);
    if (dbMarket.resolution) throw new TradeError("This market is already resolved");
    if (dbMarket.type === "POLL") throw new TradeError("Limit orders are not available on polls");
    let outcome = "";
    let answerId = "";
    if (dbMarket.type === "BINARY" || dbMarket.type === "SCALAR" || dbMarket.type === "INDEPENDENT") {
      if (input.outcome !== "YES" && input.outcome !== "NO") {
        throw new TradeError(dbMarket.type === "SCALAR" ? "Choose Higher or Lower" : "Choose YES or NO");
      }
      outcome = input.outcome;
      if (dbMarket.type === "INDEPENDENT") {
        const answer = dbMarket.answers.find((item) => item.id === input.answerId);
        if (!answer) throw new TradeError("Choose an answer");
        answerId = answer.id;
      }
    } else {
      const answer = dbMarket.answers.find((item) => item.id === input.answerId);
      if (!answer) throw new TradeError("Choose an answer");
      outcome = answer.text;
      answerId = answer.id;
    }
    assertCanTrade(userId, dbMarket);
    const market = toLedger(dbMarket);
    await tx.user.update({ where: { id: user.id }, data: { balance: user.balance - amount } });
    const orderId = uid("ord");
    await tx.limitOrder.create({
      data: {
        id: orderId,
        userId,
        marketId: market.id,
        outcome,
        answerId,
        limitProb,
        amount,
        remaining: amount,
        status: "OPEN",
      },
    });
    await matchLimits(tx, market, slug);
    await snapshotWorth(tx, userId);
    const order = await tx.limitOrder.findUniqueOrThrow({ where: { id: orderId } });
    const updated = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const priced = answerId ? market.answers.find((item) => item.id === answerId)?.probability : market.probability;
    return {
      id: order.id,
      status: order.status,
      remaining: order.remaining,
      limitProb: order.limitProb,
      outcome: order.outcome,
      balance: updated.balance,
      probability: priced ?? market.probability,
    };
  });
}

export async function cancelLimitOrderById(userId: string, orderId: string) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.limitOrder.findUnique({ where: { id: orderId } });
    if (!order || order.userId !== userId) throw new TradeError("Order not found", 404);
    if (order.status !== "OPEN") throw new TradeError("That order is no longer open");
    await tx.user.update({ where: { id: userId }, data: { balance: { increment: order.remaining } } });
    await tx.limitOrder.update({ where: { id: orderId }, data: { status: "CANCELLED", remaining: 0 } });
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    return { balance: user.balance, refunded: order.remaining };
  });
}

export async function voteOnPoll(userId: string, slug: string, answerId: string) {
  const market = await prisma.market.findUnique({
    where: { slug },
    include: { answers: { orderBy: { sortIndex: "asc" } }, pollVotes: true },
  });
  if (!market) throw new TradeError("Market not found", 404);
  if (market.type !== "POLL") throw new TradeError("This is not a poll");
  if (market.resolution) throw new TradeError("This poll is closed");
  if (!market.answers.some((answer) => answer.id === answerId)) throw new TradeError("Choose one of the options");
  await prisma.pollVote.upsert({
    where: { userId_marketId: { userId, marketId: market.id } },
    create: { id: uid("vote"), userId, marketId: market.id, answerId, createdAt: new Date() },
    update: { answerId },
  });
  const ballots = market.pollVotes
    .filter((vote) => vote.userId !== userId)
    .concat([{ userId, answerId, id: "", marketId: market.id, createdAt: new Date() }]);
  return tallyPoll(
    market.answers.map((answer) => answer.id),
    ballots.map((vote) => ({ userId: vote.userId, answerId: vote.answerId })),
  );
}

export async function setFollow(userId: string, username: string, follow: boolean) {
  const target = await prisma.user.findUnique({ where: { username } });
  if (!target) throw new TradeError("Trader not found", 404);
  if (target.id === userId) throw new TradeError("You cannot follow yourself");
  if (follow) {
    await prisma.follow.upsert({
      where: { followerId_followingId: { followerId: userId, followingId: target.id } },
      create: { followerId: userId, followingId: target.id },
      update: {},
    });
  } else {
    await prisma.follow.deleteMany({ where: { followerId: userId, followingId: target.id } });
  }
  return { following: follow };
}

export async function sendTip(fromId: string, username: string, amount: number, note = "") {
  assertStake(amount, "A tip");
  const text = note.trim();
  if (text.length > 280) throw new TradeError("Keep the note under 280 characters");
  return prisma.$transaction(async (tx) => {
    const from = await tx.user.findUnique({ where: { id: fromId } });
    const to = await tx.user.findUnique({ where: { username } });
    if (!from || !to) throw new TradeError("Trader not found", 404);
    if (from.id === to.id) throw new TradeError("You cannot send TP to yourself");
    if (from.balance + 1e-8 < amount) throw new TradeError("Not enough TP in your balance");
    await tx.user.update({ where: { id: from.id }, data: { balance: from.balance - amount } });
    await tx.user.update({ where: { id: to.id }, data: { balance: { increment: amount } } });
    await tx.tip.create({
      data: { id: uid("tip"), fromId: from.id, toId: to.id, amount, note: text, createdAt: new Date() },
    });
    await pushNote(tx, {
      data: {
        id: uid("ntf"),
        userId: to.id,
        type: "TIP",
        title: "TP received",
        body: `${from.name} sent you ${amount.toFixed(2)} TP${text ? `: ${text}` : "."}`,
        href: `/profile/${from.username}`,
        createdAt: new Date(),
      },
    });
    await snapshotWorth(tx, from.id);
    await snapshotWorth(tx, to.id);
    return { balance: from.balance - amount };
  });
}

export async function updateMarketByCreator(
  userId: string,
  slug: string,
  input: { description?: string; note?: string; closeAt?: string },
) {
  const market = await prisma.market.findUnique({ where: { slug } });
  if (!market) throw new TradeError("Market not found", 404);
  if (market.creatorId !== userId) throw new TradeError("Only the creator can edit this market", 403);
  if (market.resolution) throw new TradeError("This market is already resolved");
  const data: { description?: string; closeAt?: Date } = {};
  const logs: { kind: string; body: string }[] = [];
  if (input.description !== undefined) {
    const description = input.description.trim();
    if (description.length < 20 || description.length > 4000) {
      throw new TradeError("Resolution criteria need between 20 and 4000 characters");
    }
    data.description = description;
    logs.push({ kind: "description", body: "Resolution criteria were updated." });
  }
  const note = input.note?.trim() ?? "";
  if (note) {
    if (note.length > 2000) throw new TradeError("Keep the update under 2000 characters");
    logs.push({ kind: "note", body: note });
  }
  if (input.closeAt) {
    const closeAt = new Date(input.closeAt);
    if (Number.isNaN(closeAt.getTime()) || closeAt.getTime() < Date.now() + 60 * 60 * 1000) {
      throw new TradeError("Close the market at least an hour from now");
    }
    data.closeAt = closeAt;
    logs.push({ kind: "close", body: `Close time set to ${closeAt.toISOString()}.` });
  }
  if (!logs.length && !data.description && !data.closeAt) throw new TradeError("Nothing to update");
  await prisma.$transaction(async (tx) => {
    if (Object.keys(data).length) await tx.market.update({ where: { id: market.id }, data });
    if (logs.length) {
      await tx.marketUpdate.createMany({
        data: logs.map((log) => ({ id: uid("upd"), marketId: market.id, kind: log.kind, body: log.body, createdAt: new Date() })),
      });
    }
  });
  return { ok: true };
}

async function pushNote(
  db: { user: Tx["user"]; notification: Tx["notification"] },
  args: Parameters<Tx["notification"]["create"]>[0],
) {
  const userId = args.data.userId;
  if (userId) {
    const prefs = await db.user.findUnique({
      where: { id: userId },
      select: { notifyTrades: true, notifyMoves: true, notifyResolutions: true, notifySocial: true },
    });
    if (prefs && !wantsNotification(prefs, args.data.type)) return;
  }
  await db.notification.create(args);
}

async function recordStreak(tx: Tx, userId: string) {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { streak: true, lastStreakOn: true } });
  if (!user) return;
  const today = utcDay();
  const next = nextStreak(user.streak, user.lastStreakOn, today);
  if (!next.award) return;
  await tx.user.update({ where: { id: userId }, data: { streak: next.streak, lastStreakOn: today } });
}

async function notifySavers(tx: Tx, marketId: string, slug: string, question: string, before: number, after: number, actorId: string) {
  if (!shouldAlertSaver(before, after)) return;
  const marks = await tx.bookmark.findMany({ where: { marketId } });
  const points = Math.round(Math.abs(after - before) * 100);
  for (const mark of marks) {
    if (mark.userId === actorId) continue;
    await pushNote(tx, {
      data: {
        id: uid("ntf"),
        userId: mark.userId,
        type: "MOVE",
        title: "Saved market moved",
        body: `${question} moved ${points} points.`,
        href: `/market/${slug}`,
        createdAt: new Date(),
      },
    });
  }
}

async function notifyResolution(tx: Tx, marketId: string, slug: string, question: string) {
  const marks = await tx.bookmark.findMany({ where: { marketId } });
  for (const mark of marks) {
    await pushNote(tx, {
      data: {
        id: uid("ntf"),
        userId: mark.userId,
        type: "RESOLUTION",
        title: "Saved market resolved",
        body: question,
        href: `/market/${slug}`,
        createdAt: new Date(),
      },
    });
  }
}

async function fireAlerts(tx: Tx, marketId: string, slug: string, question: string, before: number, after: number) {
  const alerts = await tx.priceAlert.findMany({ where: { marketId, active: true } });
  for (const alert of alerts) {
    const direction = alert.direction === "below" ? "below" : "above";
    if (!alertCrossed(direction, alert.threshold, before, after)) continue;
    await tx.priceAlert.update({ where: { id: alert.id }, data: { active: false } });
    await pushNote(tx, {
      data: {
        id: uid("ntf"),
        userId: alert.userId,
        type: "ALERT",
        title: "Probability alert",
        body: `${question} crossed ${Math.round(alert.threshold * 100)}%.`,
        href: `/market/${slug}`,
        createdAt: new Date(),
      },
    });
  }
}

export async function createPriceAlert(userId: string, slug: string, threshold: number, direction: "above" | "below") {
  if (!Number.isFinite(threshold) || threshold <= 0.01 || threshold >= 0.99) throw new TradeError("Set a threshold between 2% and 98%");
  if (direction !== "above" && direction !== "below") throw new TradeError("Choose above or below");
  const market = await prisma.market.findUnique({ where: { slug }, select: { id: true, resolution: true } });
  if (!market) throw new TradeError("Market not found", 404);
  if (market.resolution) throw new TradeError("This market is already resolved");
  const open = await prisma.priceAlert.count({ where: { userId, marketId: market.id, active: true } });
  if (open >= 3) throw new TradeError("Three active alerts is the limit on one market");
  await prisma.priceAlert.create({
    data: { id: uid("alr"), userId, marketId: market.id, threshold, direction, active: true },
  });
  return { ok: true };
}

const REPORT_REASONS = new Set(["criteria", "duplicate", "abuse", "other"]);

export async function quoteClose(
  userId: string,
  slug: string,
  input: { shares: number; outcome?: "YES" | "NO"; answerId?: string },
) {
  const dbMarket = await prisma.market.findUnique({ where: { slug }, include: { answers: true, positions: true } });
  if (!dbMarket) throw new TradeError("Market not found", 404);
  if (marketPhase(dbMarket.closeAt, dbMarket.resolution) !== "open") throw new TradeError("This market is not open");
  const market = toLedger(dbMarket);
  const before = market.probability;
  const wallet: Wallet = { id: userId, balance: 1_000_000 };
  const fill = sell(structuredClone(market), wallet, input);
  return {
    proceeds: fill.amount,
    before,
    after: fill.probAfter,
    impact: Math.round((fill.probAfter - before) * 1000) / 10,
  };
}

export async function fileDispute(userId: string, slug: string, body: string) {
  const text = body.trim();
  if (text.length < 8 || text.length > 500) throw new TradeError("A dispute needs 8 to 500 characters");
  const market = await prisma.market.findUnique({
    where: { slug },
    select: { id: true, slug: true, question: true, resolution: true, resolvedAt: true, creatorId: true },
  });
  if (!market) throw new TradeError("Market not found", 404);
  if (!market.resolution || !disputeWindowOpen(market.resolvedAt)) throw new TradeError("The dispute window is closed");
  if (market.creatorId === userId) throw new TradeError("The creator resolves the market. A dispute comes from someone else.");
  await prisma.dispute.create({ data: { id: uid("dsp"), userId, marketId: market.id, body: text } });
  await pushNote(prisma, {
    data: {
      id: uid("ntf"),
      userId: market.creatorId,
      type: "DISPUTE",
      title: "Resolution disputed",
      body: text,
      href: `/market/${market.slug}`,
      createdAt: new Date(),
    },
  });
  return { ok: true };
}

export async function reportMarket(userId: string, slug: string, reason: string, note: string) {
  if (!REPORT_REASONS.has(reason)) throw new TradeError("Choose a reason");
  const market = await prisma.market.findUnique({ where: { slug }, select: { id: true } });
  if (!market) throw new TradeError("Market not found", 404);
  const open = await prisma.marketReport.findFirst({ where: { userId, marketId: market.id, status: "open" } });
  if (open) throw new TradeError("You already flagged this market");
  await prisma.marketReport.create({
    data: { id: uid("rpt"), userId, marketId: market.id, reason, note: note.trim().slice(0, 500), status: "open" },
  });
  return { ok: true };
}

export async function listOpenReports(viewerId: string) {
  const viewer = await prisma.user.findUnique({ where: { id: viewerId }, select: { isResolver: true } });
  const rows = await prisma.marketReport.findMany({
    where: { status: "open" },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      user: { select: { username: true, name: true } },
      market: { select: { slug: true, question: true } },
      reviews: { select: { userId: true } },
    },
  });
  return rows.map((report) => ({
    ...report,
    reviewCount: report.reviews.length,
    agreed: report.reviews.some((review) => review.userId === viewerId),
    own: report.userId === viewerId,
    viewerIsResolver: Boolean(viewer?.isResolver),
  }));
}

export async function dismissReport(userId: string, id: string) {
  const reviewer = await prisma.user.findUnique({ where: { id: userId }, select: { isResolver: true } });
  if (!reviewer?.isResolver) throw new TradeError("Only a resolver can dismiss a flag", 403);
  const report = await prisma.marketReport.findUnique({ where: { id }, include: { reviews: true } });
  if (!report || report.status !== "open") throw new TradeError("Report not found", 404);
  if (report.userId === userId) throw new TradeError("You can't dismiss a flag you filed");
  if (!report.reviews.some((review) => review.userId === userId)) {
    await prisma.reportReview.create({ data: { id: uid("rev"), reportId: report.id, userId } });
  }
  await prisma.marketReport.update({ where: { id }, data: { status: "dismissed" } });
  return { ok: true, dismissed: true, reviews: 1, needed: 1 };
}

const RECENT_LIMIT = 8;

export async function rememberSearch(userId: string, query: string) {
  const text = query.trim().slice(0, 200);
  if (text.length < 2) throw new TradeError("Search for at least 2 characters");
  await prisma.recentSearch.upsert({
    where: { userId_query: { userId, query: text } },
    create: { id: uid("rec"), userId, query: text, createdAt: new Date() },
    update: { createdAt: new Date() },
  });
  const extra = await prisma.recentSearch.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    skip: RECENT_LIMIT,
    select: { id: true },
  });
  if (extra.length) await prisma.recentSearch.deleteMany({ where: { id: { in: extra.map((row) => row.id) } } });
  return { ok: true };
}

export async function listRecentSearches(userId: string) {
  const rows = await prisma.recentSearch.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: RECENT_LIMIT,
  });
  return rows.map((row) => row.query);
}

export async function rotateApiKey(userId: string) {
  const apiKey = `tpg_${randomBytes(18).toString("base64url")}`;
  await prisma.user.update({ where: { id: userId }, data: { apiKey } });
  return { apiKey };
}

export async function revokeApiKey(userId: string) {
  await prisma.user.update({ where: { id: userId }, data: { apiKey: null } });
  return { apiKey: null };
}

export async function userForApiKey(token: string) {
  const apiKey = token.trim();
  if (!apiKey.startsWith("tpg_")) return null;
  return prisma.user.findUnique({ where: { apiKey }, select: { id: true } });
}

export async function saveSearch(userId: string, label: string, query: string) {
  const name = label.trim().slice(0, 60);
  const stored = query.trim().slice(0, 300);
  if (name.length < 2 || stored.length < 1) throw new TradeError("Name the search");
  const count = await prisma.savedSearch.count({ where: { userId } });
  if (count >= 12) throw new TradeError("Twelve saved searches is the limit");
  await prisma.savedSearch.create({ data: { id: uid("src"), userId, label: name, query: stored } });
  return { ok: true };
}

export async function listSavedSearches(userId: string) {
  return prisma.savedSearch.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
}

const AVATAR_COLORS = ["#5c6b4a", "#676be0", "#8a6a4b", "#4b6d78", "#7a4e5a", "#3d4a3a"];

export async function updateSettings(
  userId: string,
  input: {
    name?: string;
    bio?: string;
    avatarColor?: string;
    notifyTrades?: boolean;
    notifyMoves?: boolean;
    notifyResolutions?: boolean;
    notifySocial?: boolean;
    feedDensity?: string;
    lang?: string;
    theme?: string;
  },
) {
  const data: {
    name?: string;
    bio?: string;
    avatarColor?: string;
    notifyTrades?: boolean;
    notifyMoves?: boolean;
    notifyResolutions?: boolean;
    notifySocial?: boolean;
    feedDensity?: string;
    lang?: string;
    theme?: string;
  } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 40) throw new TradeError("Display names need 2 to 40 characters");
    data.name = name;
  }
  if (input.bio !== undefined) {
    if (input.bio.trim().length > 280) throw new TradeError("Bios stay under 280 characters");
    data.bio = input.bio.trim();
  }
  if (input.avatarColor !== undefined) {
    if (!AVATAR_COLORS.includes(input.avatarColor)) throw new TradeError("Choose one of the avatar colors");
    data.avatarColor = input.avatarColor;
  }
  if (input.feedDensity === "compact" || input.feedDensity === "comfortable") data.feedDensity = input.feedDensity;
  if (input.lang !== undefined) {
    if (input.lang !== "en" && input.lang !== "zh") throw new TradeError("Choose English");
    data.lang = "en";
  }
  if (input.theme !== undefined) {
    if (input.theme !== "atelier" && input.theme !== "stone" && input.theme !== "charcoal") throw new TradeError("Choose a theme");
    data.theme = input.theme;
  }
  for (const key of ["notifyTrades", "notifyMoves", "notifyResolutions", "notifySocial"] as const) {
    if (typeof input[key] === "boolean") data[key] = input[key];
  }
  if (!Object.keys(data).length) throw new TradeError("Nothing to update");
  await prisma.user.update({ where: { id: userId }, data });
  return { ok: true };
}

export async function claimQuest(userId: string) {
  const today = utcDay();
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new TradeError("Sign in required", 401);
    if (user.lastStreakOn !== today) throw new TradeError("Place a trade today before claiming the streak bonus");
    if (user.questClaimedOn === today) return { awarded: false, balance: user.balance, streak: user.streak, message: "Today's streak bonus is already claimed." };
    const updated = await tx.user.update({
      where: { id: userId },
      data: { balance: user.balance + 5, questClaimedOn: today },
    });
    return { awarded: true, balance: updated.balance, streak: user.streak, message: "5 TP added for today's streak." };
  });
}

export async function setTopicFollow(userId: string, topicId: string, follow: boolean) {
  const topic = TOPICS.find((item) => item.id === topicId);
  if (!topic || topic.id === "all") throw new TradeError("Unknown topic");
  if (follow) {
    await prisma.topicFollow.upsert({
      where: { userId_topic: { userId, topic: topicId } },
      create: { userId, topic: topicId },
      update: {},
    });
  } else {
    await prisma.topicFollow.deleteMany({ where: { userId, topic: topicId } });
  }
  return { following: follow, topic: topic.label };
}

async function snapshotWorth(tx: Tx, userId: string) {
  const user = await tx.user.findUnique({ where: { id: userId } });
  if (!user) return;
  const positions = await tx.position.findMany({
    where: { userId },
    include: { market: { include: { answers: true } } },
  });
  let marks = 0;
  for (const position of positions) {
    if (position.market.resolution || position.market.type === "POLL") continue;
    if (position.market.type === "BINARY" || position.market.type === "SCALAR") {
      const pool = { yes: position.market.poolYes, no: position.market.poolNo, p: position.market.p };
      marks += quoteBinarySell(pool, "YES", position.sharesYes) + quoteBinarySell(pool, "NO", position.sharesNo);
    } else if (position.market.type === "INDEPENDENT") {
      const answer = position.market.answers.find((row) => row.id === position.answerId);
      if (answer) {
        marks += position.sharesYes * answer.probability + position.sharesNo * (1 - answer.probability);
      }
    } else {
      const answers = [...position.market.answers].sort((a, b) => a.sortIndex - b.sortIndex);
      const index = answers.findIndex((answer) => answer.id === position.answerId);
      if (index >= 0) marks += quoteMultiSell({ pools: answers.map((answer) => answer.pool) }, index, position.shares);
    }
  }
  await tx.worthPoint.create({
    data: { id: uid("wth"), userId, worth: user.balance + marks, createdAt: new Date() },
  });
}

export async function claimDailyBonus(userId: string) {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new TradeError("Sign in required", 401);
    if (user.lastBonusAt && user.lastBonusAt >= start) {
      return { awarded: false, balance: user.balance, message: "Today's bonus is already claimed." };
    }
    const updated = await tx.user.update({
      where: { id: userId },
      data: { balance: user.balance + 50, lastBonusAt: new Date() },
    });
    await pushNote(tx, {
      data: {
        id: uid("ntf"),
        userId,
        type: "BONUS",
        title: "Daily bonus",
        body: "50 TP added to your balance.",
        href: "/portfolio",
        createdAt: new Date(),
      },
    });
    await snapshotWorth(tx, userId);
    return { awarded: true, balance: updated.balance, message: "50 TP added." };
  });
}
