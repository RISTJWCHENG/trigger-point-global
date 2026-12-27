import { afterAll, beforeEach, expect, it } from "vitest";
import { registerUser } from "./auth";
import { prisma } from "./db";
import { addLiquidity, claimQuest, createMarket, deleteComment, dismissReport, editComment, listRecentSearches, placeBet, placeLimitOrder, postComment, rememberSearch, reportMarket, revokeApiKey, rotateApiKey, sellShares, sendTip, setFollow, settleMarket, toggleBookmark, toggleCommentLike, updateMarketByCreator, updateSettings, userForApiKey } from "./market-service";

async function reset() {
  await prisma.commentLike.deleteMany();
  await prisma.tip.deleteMany();
  await prisma.follow.deleteMany();
  await prisma.topicFollow.deleteMany();
  await prisma.priceAlert.deleteMany();
  await prisma.reportReview.deleteMany();
  await prisma.marketReport.deleteMany();
  await prisma.dispute.deleteMany();
  await prisma.recentSearch.deleteMany();
  await prisma.savedSearch.deleteMany();
  await prisma.marketUpdate.deleteMany();
  await prisma.limitOrder.deleteMany();
  await prisma.pollVote.deleteMany();
  await prisma.worthPoint.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.bookmark.deleteMany();
  await prisma.pnlEntry.deleteMany();
  await prisma.comment.deleteMany({ where: { parentId: { not: null } } });
  await prisma.comment.deleteMany();
  await prisma.probPoint.deleteMany();
  await prisma.trade.deleteMany();
  await prisma.position.deleteMany();
  await prisma.answer.deleteMany();
  await prisma.market.deleteMany();
  await prisma.user.deleteMany();
}

beforeEach(reset);
afterAll(async () => {
  await prisma.$disconnect();
});

function future(days = 20) {
  return new Date(Date.now() + days * 86_400_000);
}

async function wealth() {
  const users = await prisma.user.aggregate({ _sum: { balance: true } });
  const markets = await prisma.market.aggregate({ _sum: { pot: true } });
  return (users._sum.balance ?? 0) + (markets._sum.pot ?? 0);
}

it("buys, sells, and resolves a binary market without creating or destroying TP", async () => {
  const user = await registerUser({
    username: "ada",
    name: "Ada Lane",
    email: "ada@example.com",
    password: "secret12",
  });
  const before = await wealth();
  expect(before).toBeCloseTo(1000, 4);

  const created = await createMarket({
    creatorId: user.id,
    question: "Will the test desk stay solvent through resolution?",
    description: "Resolves YES if the balance returns to the starting grant.",
    type: "BINARY",
    topic: "economics",
    closeAt: future(),
    ante: 100,
    probability: 0.42,
  });

  const bought = await placeBet(user.id, created.slug, { amount: 40, outcome: "YES" });
  expect(bought.probAfter).toBeGreaterThan(0.42);
  expect(bought.shares).toBeGreaterThan(40);
  expect(bought.balance).toBeCloseTo(860, 4);
  expect(await wealth()).toBeCloseTo(before, 3);

  const position = await prisma.position.findFirstOrThrow({ where: { userId: user.id } });
  const sold = await sellShares(user.id, created.slug, { shares: position.sharesYes, outcome: "YES" });
  expect(sold.amount).toBeCloseTo(40, 2);
  expect(sold.balance).toBeCloseTo(900, 2);

  const again = await placeBet(user.id, created.slug, { amount: 25, outcome: "NO" });
  expect(again.probAfter).toBeLessThan(bought.probAfter);
  await settleMarket(user.id, created.slug, { resolution: "YES" });

  const market = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug } });
  const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  expect(market.resolution).toBe("YES");
  expect(market.pot).toBeCloseTo(0, 4);
  expect(market.probability).toBeCloseTo(1, 4);
  expect(updated.balance).toBeCloseTo(1000, 2);
  expect(await wealth()).toBeCloseTo(before, 2);
});

it("moves a multiple-choice answer and pays the winner", async () => {
  const user = await registerUser({
    username: "bea",
    name: "Bea Cole",
    email: "bea@example.com",
    password: "secret12",
  });
  const before = await wealth();
  const created = await createMarket({
    creatorId: user.id,
    question: "Which of these answers clears the pool?",
    description: "Resolves to the answer named by the creator in the test.",
    type: "MULTIPLE",
    topic: "ai",
    closeAt: future(),
    ante: 150,
    answers: [{ text: "Alpha" }, { text: "Beta" }, { text: "Gamma" }],
  });
  const market = await prisma.market.findUniqueOrThrow({
    where: { slug: created.slug },
    include: { answers: { orderBy: { sortIndex: "asc" } } },
  });
  expect(market.answers.reduce((sum, answer) => sum + answer.probability, 0)).toBeCloseTo(1, 6);

  const target = market.answers[1];
  const bought = await placeBet(user.id, created.slug, { amount: 30, answerId: target.id });
  expect(bought.probAfter).toBeGreaterThan(target.probability);
  const after = await prisma.answer.findMany({ where: { marketId: market.id } });
  expect(after.reduce((sum, answer) => sum + answer.probability, 0)).toBeCloseTo(1, 6);

  await settleMarket(user.id, created.slug, { resolution: "ANSWER", answerId: target.id });
  const settled = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const pot = await prisma.market.findUniqueOrThrow({ where: { id: market.id } });
  expect(pot.resolution).toBe(target.id);
  expect(pot.pot).toBeCloseTo(0, 4);
  expect(settled.balance).toBeGreaterThan(1000 - 150);
  expect(await wealth()).toBeCloseTo(before, 2);
});

it("cancels a market and returns the stake and the ante", async () => {
  const user = await registerUser({
    username: "cio",
    name: "Cio Marsh",
    email: "cio@example.com",
    password: "secret12",
  });
  const created = await createMarket({
    creatorId: user.id,
    question: "Will this cancelled market refund both sides?",
    description: "Resolves N/A so every net stake goes back to the trader.",
    type: "BINARY",
    topic: "tech",
    closeAt: future(),
    ante: 80,
    probability: 0.5,
  });
  await placeBet(user.id, created.slug, { amount: 20, outcome: "YES" });
  await settleMarket(user.id, created.slug, { resolution: "CANCEL" });
  const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  expect(updated.balance).toBeCloseTo(1000, 2);
});

it("adds liquidity without moving the probability or leaking TP", async () => {
  const user = await registerUser({
    username: "lio",
    name: "Lio Marsh",
    email: "lio@example.com",
    password: "secret12",
  });
  const before = await wealth();
  const created = await createMarket({
    creatorId: user.id,
    question: "Will a subsidy leave this price alone?",
    description: "Adding liquidity should deepen the pool and keep the probability.",
    type: "BINARY",
    topic: "tech",
    closeAt: future(),
    ante: 100,
    probability: 0.37,
  });
  const open = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug } });
  await placeBet(user.id, created.slug, { amount: 25, outcome: "YES" });
  const moved = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug } });
  expect(moved.probability).toBeGreaterThan(open.probability);
  await addLiquidity(user.id, created.slug, 60);
  const deeper = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug } });
  expect(deeper.probability).toBeCloseTo(moved.probability, 8);
  expect(deeper.poolYes).toBeGreaterThan(moved.poolYes);
  expect(deeper.poolNo).toBeGreaterThan(moved.poolNo);
  expect(deeper.liquidity).toBeCloseTo(moved.liquidity + 60, 4);
  expect(await wealth()).toBeCloseTo(before, 2);
});

it("blocks the creator from betting when they opted out", async () => {
  const user = await registerUser({
    username: "nope",
    name: "Nope Lane",
    email: "nope@example.com",
    password: "secret12",
  });
  const created = await createMarket({
    creatorId: user.id,
    question: "Will the creator stay out of this market?",
    description: "The creator blocked themselves so a referee can resolve it.",
    type: "BINARY",
    topic: "tech",
    closeAt: future(),
    ante: 80,
    probability: 0.5,
    creatorBlocked: true,
  });
  await expect(placeBet(user.id, created.slug, { amount: 10, outcome: "YES" })).rejects.toThrow(/blocked themselves/);
});

it("likes, edits, and deletes a comment", async () => {
  const user = await registerUser({
    username: "cmt",
    name: "Cmt Lane",
    email: "cmt@example.com",
    password: "secret12",
  });
  const created = await createMarket({
    creatorId: user.id,
    question: "Will comments keep their edits and likes?",
    description: "A short market used only to hang a comment thread on.",
    type: "BINARY",
    topic: "tech",
    closeAt: future(),
    ante: 80,
    probability: 0.5,
  });
  const comment = await postComment(user.id, created.slug, "First read of the criteria.");
  const liked = await toggleCommentLike(user.id, comment.id);
  expect(liked).toEqual({ liked: true, likes: 1 });
  const cleared = await toggleCommentLike(user.id, comment.id);
  expect(cleared).toEqual({ liked: false, likes: 0 });
  const edited = await editComment(user.id, comment.id, "Revised read of the criteria.");
  expect(edited.editedAt).toBeTruthy();
  await deleteComment(user.id, comment.id);
  const row = await prisma.comment.findUniqueOrThrow({ where: { id: comment.id } });
  expect(row.deleted).toBe(true);
});

it("follows and unfollows another trader, and refuses a self follow", async () => {
  const ada = await registerUser({ username: "adaf", name: "Ada Follow", email: "adaf@example.com", password: "secret12" });
  const bea = await registerUser({ username: "beaf", name: "Bea Follow", email: "beaf@example.com", password: "secret12" });
  await expect(setFollow(ada.id, "adaf", true)).rejects.toThrow(/yourself/);
  expect(await setFollow(ada.id, "beaf", true)).toEqual({ following: true });
  expect(await prisma.follow.count({ where: { followerId: ada.id, followingId: bea.id } })).toBe(1);
  expect(await setFollow(ada.id, "beaf", false)).toEqual({ following: false });
  expect(await prisma.follow.count()).toBe(0);
});

it("transfers TP atomically and rejects an empty purse or a self transfer", async () => {
  const ada = await registerUser({ username: "adat", name: "Ada Tip", email: "adat@example.com", password: "secret12" });
  const bea = await registerUser({ username: "beat", name: "Bea Tip", email: "beat@example.com", password: "secret12" });
  const before = await wealth();
  await sendTip(ada.id, "beat", 25, "for the close");
  const from = await prisma.user.findUniqueOrThrow({ where: { id: ada.id } });
  const to = await prisma.user.findUniqueOrThrow({ where: { id: bea.id } });
  expect(from.balance).toBeCloseTo(975, 4);
  expect(to.balance).toBeCloseTo(1025, 4);
  expect(await wealth()).toBeCloseTo(before, 2);
  await expect(sendTip(ada.id, "adat", 5)).rejects.toThrow(/yourself/);
  await expect(sendTip(ada.id, "beat", 5000)).rejects.toThrow(/Not enough/);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: ada.id } })).balance).toBeCloseTo(975, 4);
});

it("lets only the creator rewrite criteria and move the close", async () => {
  const ada = await registerUser({ username: "adac", name: "Ada Create", email: "adac@example.com", password: "secret12" });
  const bea = await registerUser({ username: "beac", name: "Bea Create", email: "beac@example.com", password: "secret12" });
  const created = await createMarket({
    creatorId: ada.id,
    question: "Will the creator be allowed to extend this close?",
    description: "The original criteria stay until the creator posts a revision.",
    type: "BINARY",
    topic: "tech",
    closeAt: future(10),
    ante: 80,
    probability: 0.5,
  });
  await expect(updateMarketByCreator(bea.id, created.slug, { note: "Not mine" })).rejects.toThrow(/Only the creator/);
  const nextClose = future(40).toISOString();
  await updateMarketByCreator(ada.id, created.slug, {
    description: "Revised criteria: this resolves on the written source, not a rumor.",
    note: "Clarified the source.",
    closeAt: nextClose,
  });
  const market = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug }, include: { updates: true } });
  expect(market.description).toContain("Revised criteria");
  expect(market.closeAt.toISOString()).toBe(nextClose);
  expect(market.updates.map((update) => update.kind).sort()).toEqual(["close", "description", "note"]);
});

it("prices a numeric bucket market without leaking TP", async () => {
  const user = await registerUser({ username: "num", name: "Num Lane", email: "num@example.com", password: "secret12" });
  const before = await wealth();
  const created = await createMarket({
    creatorId: user.id,
    question: "Which bucket holds the June print?",
    description: "Resolves to the bucket that contains the official print.",
    type: "NUMERIC",
    topic: "economics",
    closeAt: future(),
    ante: 100,
    answers: [{ text: "Below 2" }, { text: "2 – 3" }, { text: "3 or above" }],
  });
  const market = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug }, include: { answers: { orderBy: { sortIndex: "asc" } } } });
  expect(market.type).toBe("NUMERIC");
  expect(market.answers.reduce((sum, answer) => sum + answer.probability, 0)).toBeCloseTo(1, 6);
  const target = market.answers[1];
  const bought = await placeBet(user.id, created.slug, { amount: 20, answerId: target.id });
  expect(bought.probAfter).toBeGreaterThan(target.probability);
  expect(await wealth()).toBeCloseTo(before, 2);
  const quest = await claimQuest(user.id);
  expect(quest.awarded).toBe(true);
  expect(quest.streak).toBe(1);
  expect(await claimQuest(user.id)).toMatchObject({ awarded: false });
});

it("notifies someone who saved a market after a 10 point move", async () => {
  const maker = await registerUser({ username: "mak", name: "Mak Lane", email: "mak@example.com", password: "secret12" });
  const watcher = await registerUser({ username: "wat", name: "Wat Lane", email: "wat@example.com", password: "secret12" });
  const created = await createMarket({
    creatorId: maker.id,
    question: "Will this saved market jump ten points?",
    description: "A binary used to check the saver alert threshold.",
    type: "BINARY",
    topic: "tech",
    closeAt: future(),
    ante: 80,
    probability: 0.4,
  });
  await toggleBookmark(watcher.id, created.slug);
  await placeBet(maker.id, created.slug, { amount: 40, outcome: "YES" });
  const notes = await prisma.notification.findMany({ where: { userId: watcher.id, type: "MOVE" } });
  expect(notes.length).toBeGreaterThan(0);
});

it("stores language and theme on the user and rejects unknown values", async () => {
  const user = await registerUser({ username: "pref", name: "Pref Lane", email: "pref@example.com", password: "secret12" });
  await updateSettings(user.id, { lang: "zh", theme: "charcoal" });
  const saved = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  expect(saved.lang).toBe("en");
  expect(saved.theme).toBe("charcoal");
  await expect(updateSettings(user.id, { lang: "fr" })).rejects.toThrow(/English/);
  await expect(updateSettings(user.id, { theme: "neon" })).rejects.toThrow(/theme/);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).lang).toBe("en");
});

it("lets only a resolver dismiss a flag, and not one they filed", async () => {
  const maker = await registerUser({ username: "flagm", name: "Flag Maker", email: "flagm@example.com", password: "secret12" });
  const reporter = await registerUser({ username: "flagr", name: "Flag Reporter", email: "flagr@example.com", password: "secret12" });
  const reader = await registerUser({ username: "flag1", name: "Flag One", email: "flag1@example.com", password: "secret12" });
  const resolver = await registerUser({ username: "flag2", name: "Flag Two", email: "flag2@example.com", password: "secret12" });
  await prisma.user.update({ where: { id: resolver.id }, data: { isResolver: true } });
  const created = await createMarket({
    creatorId: maker.id,
    question: "Will this flag need a resolver?",
    description: "A binary used to check the moderation queue.",
    type: "BINARY",
    topic: "tech",
    closeAt: future(),
    ante: 50,
    probability: 0.5,
  });
  await reportMarket(reporter.id, created.slug, "criteria", "The source is missing.");
  const report = await prisma.marketReport.findFirstOrThrow({ where: { marketId: (await prisma.market.findUniqueOrThrow({ where: { slug: created.slug } })).id } });
  await expect(dismissReport(reader.id, report.id)).rejects.toThrow(/resolver/);
  expect((await prisma.marketReport.findUniqueOrThrow({ where: { id: report.id } })).status).toBe("open");
  await prisma.user.update({ where: { id: reporter.id }, data: { isResolver: true } });
  await expect(dismissReport(reporter.id, report.id)).rejects.toThrow(/filed/);
  const done = await dismissReport(resolver.id, report.id);
  expect(done).toMatchObject({ dismissed: true, needed: 1 });
  expect((await prisma.marketReport.findUniqueOrThrow({ where: { id: report.id } })).status).toBe("dismissed");
});

it("rejects a stake above the cap", async () => {
  const user = await registerUser({ username: "huge", name: "Huge Lane", email: "huge@example.com", password: "secret12" });
  const created = await createMarket({
    creatorId: user.id,
    question: "Will an oversized stake be refused?",
    description: "A binary used to check the stake ceiling.",
    type: "BINARY",
    topic: "tech",
    closeAt: future(),
    ante: 50,
    probability: 0.5,
  });
  await expect(placeBet(user.id, created.slug, { amount: 100_001, outcome: "YES" })).rejects.toThrow(/100,000/);
});

it("keeps the eight newest searches for a user", async () => {
  const user = await registerUser({ username: "recs", name: "Rec Lane", email: "recs@example.com", password: "secret12" });
  for (let index = 0; index < 9; index += 1) {
    await rememberSearch(user.id, `query ${index}`);
  }
  await rememberSearch(user.id, "query 3");
  const recent = await listRecentSearches(user.id);
  expect(recent).toHaveLength(8);
  expect(recent[0]).toBe("query 3");
  expect(recent).not.toContain("query 0");
  await expect(rememberSearch(user.id, " ")).rejects.toThrow(/2 characters/);
});

it("rotates and revokes a read API key", async () => {
  const user = await registerUser({ username: "keys", name: "Key Lane", email: "keys@example.com", password: "secret12" });
  const first = await rotateApiKey(user.id);
  const second = await rotateApiKey(user.id);
  expect(first.apiKey.startsWith("tpg_")).toBe(true);
  expect(second.apiKey).not.toBe(first.apiKey);
  expect(await userForApiKey(first.apiKey)).toBeNull();
  expect((await userForApiKey(second.apiKey))?.id).toBe(user.id);
  expect(await userForApiKey("nope")).toBeNull();
  await revokeApiKey(user.id);
  expect(await userForApiKey(second.apiKey)).toBeNull();
});

it("rests and fills a numeric limit on one bucket", async () => {
  const user = await registerUser({ username: "limn", name: "Lim Num", email: "limn@example.com", password: "secret12" });
  const created = await createMarket({
    creatorId: user.id,
    question: "Which bucket gets the limit order?",
    description: "Resolves to the bucket that contains the official print.",
    type: "NUMERIC",
    topic: "economics",
    closeAt: future(),
    ante: 120,
    answers: [{ text: "Below 2" }, { text: "2 to 3" }, { text: "3 or above" }],
  });
  const market = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug }, include: { answers: { orderBy: { sortIndex: "asc" } } } });
  const target = market.answers[1];
  await expect(placeLimitOrder(user.id, created.slug, { amount: 15, limitProb: 0.4 })).rejects.toThrow(/answer/);
  const resting = await placeLimitOrder(user.id, created.slug, { amount: 15, answerId: target.id, limitProb: 0.2 });
  expect(resting.status).toBe("OPEN");
  expect(resting.remaining).toBe(15);
  const crossing = await placeLimitOrder(user.id, created.slug, { amount: 25, answerId: target.id, limitProb: 0.7 });
  expect(crossing.status === "FILLED" || crossing.remaining < 25).toBe(true);
  const after = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug }, include: { answers: true } });
  const priced = after.answers.find((answer) => answer.id === target.id)!;
  expect(priced.probability).toBeGreaterThan(target.probability);
  expect(priced.probability).toBeLessThanOrEqual(0.72);
});

it("creates and trades an independent market without renormalizing siblings", async () => {
  const user = await registerUser({ username: "indy", name: "Indy Lane", email: "indy@example.com", password: "secret12" });
  const created = await createMarket({
    creatorId: user.id,
    question: "Which of these independent events happen?",
    description: "Each answer resolves YES or NO on its own from the named source.",
    type: "INDEPENDENT",
    topic: "culture",
    closeAt: future(),
    ante: 100,
    answers: [
      { text: "Alpha happens", probability: 0.8 },
      { text: "Beta happens", probability: 0.7 },
    ],
  });
  const before = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug }, include: { answers: { orderBy: { sortIndex: "asc" } } } });
  expect(before.answers[0].probability + before.answers[1].probability).toBeGreaterThan(1);
  const bought = await placeBet(user.id, created.slug, { amount: 20, answerId: before.answers[0].id, outcome: "YES" });
  expect(bought.probAfter).toBeGreaterThan(before.answers[0].probability);
  const after = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug }, include: { answers: { orderBy: { sortIndex: "asc" } }, positions: true } });
  expect(after.answers[1].probability).toBeCloseTo(before.answers[1].probability, 6);
  expect(after.positions[0]?.sharesYes).toBeGreaterThan(20);
  const sold = await sellShares(user.id, created.slug, { shares: after.positions[0].sharesYes, answerId: before.answers[0].id, outcome: "YES" });
  expect(sold.amount).toBeGreaterThan(0);
});

it("creates and trades a scalar market with higher and lower shares", async () => {
  const user = await registerUser({ username: "scal", name: "Scal Lane", email: "scal@example.com", password: "secret12" });
  const created = await createMarket({
    creatorId: user.id,
    question: "Where will the printed rate land?",
    description: "Resolves to the official print inside the stated range.",
    type: "SCALAR",
    topic: "economics",
    closeAt: future(),
    ante: 100,
    scalar: { low: 0, high: 10, estimate: 4, unit: "%", label: "Rate" },
  });
  const opened = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug } });
  expect(opened.probability).toBeCloseTo(4, 5);
  expect(opened.poolYes).toBeGreaterThan(0);
  const bought = await placeBet(user.id, created.slug, { amount: 25, outcome: "YES" });
  expect(bought.probAfter).toBeGreaterThan(0.4);
  const moved = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug } });
  expect(moved.probability).toBeGreaterThan(4);
  const position = await prisma.position.findFirstOrThrow({ where: { userId: user.id } });
  const sold = await sellShares(user.id, created.slug, { shares: position.sharesYes, outcome: "YES" });
  expect(sold.amount).toBeGreaterThan(0);
});

it("still buys and sells a categorical answer and keeps sibling prices summing to one", async () => {
  const user = await registerUser({ username: "cate", name: "Cate Lane", email: "cate@example.com", password: "secret12" });
  const created = await createMarket({
    creatorId: user.id,
    question: "Which categorical answer wins this test?",
    description: "Resolves to the single winning answer from the named source.",
    type: "MULTIPLE",
    topic: "culture",
    closeAt: future(),
    ante: 120,
    answers: [{ text: "Red" }, { text: "Blue" }, { text: "Green" }],
  });
  const market = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug }, include: { answers: { orderBy: { sortIndex: "asc" } } } });
  await placeBet(user.id, created.slug, { amount: 30, answerId: market.answers[0].id });
  const after = await prisma.market.findUniqueOrThrow({ where: { slug: created.slug }, include: { answers: true, positions: true } });
  const sum = after.answers.reduce((total, answer) => total + answer.probability, 0);
  expect(sum).toBeCloseTo(1, 5);
  expect(after.answers.find((answer) => answer.id === market.answers[0].id)!.probability).toBeGreaterThan(market.answers[0].probability);
  const sold = await sellShares(user.id, created.slug, { shares: after.positions[0].shares, answerId: market.answers[0].id });
  expect(sold.amount).toBeGreaterThan(0);
});
