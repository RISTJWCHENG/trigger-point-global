import { prisma } from "../src/lib/db";

const problems: string[] = [];

function check(name: string, ok: boolean, detail = "") {
  if (!ok) problems.push(detail ? `${name}: ${detail}` : name);
}

async function main() {
  const [users, markets, positions, trades] = await Promise.all([
    prisma.user.findMany({ select: { id: true, balance: true, username: true } }),
    prisma.market.findMany({
      select: {
        slug: true,
        type: true,
        probability: true,
        poolYes: true,
        poolNo: true,
        pot: true,
        resolution: true,
        answers: { select: { probability: true, pool: true } },
      },
    }),
    prisma.position.findMany({ select: { shares: true, sharesYes: true, sharesNo: true, marketId: true } }),
    prisma.trade.findMany({ select: { amount: true, shares: true, probBefore: true, probAfter: true } }),
  ]);

  for (const user of users) {
    check("balance", user.balance >= -1e-6, `${user.username} balance ${user.balance}`);
  }
  for (const market of markets) {
    if (market.type === "SCALAR") {
      check("scalar estimate", Number.isFinite(market.probability), market.slug);
    } else {
      check("probability", market.probability >= 0 && market.probability <= 1, market.slug);
    }
    check("pot", market.pot >= -1e-6, market.slug);
    if (!market.resolution && (market.type === "BINARY" || market.type === "SCALAR")) {
      check("binary pool", market.poolYes > 0 && market.poolNo > 0, market.slug);
    }
    if (market.type === "MULTIPLE" || market.type === "NUMERIC") {
      const sum = market.answers.reduce((total, answer) => total + answer.probability, 0);
      check("answer sum", market.answers.length >= 2 && Math.abs(sum - 1) < 0.05, `${market.slug} ${sum}`);
      if (!market.resolution) {
        check("answer pools", market.answers.every((answer) => answer.pool > 0), market.slug);
      }
    }
    if (market.type === "INDEPENDENT") {
      check("independent answers", market.answers.length >= 2, market.slug);
      check(
        "independent prices",
        market.answers.every((answer) => answer.probability >= 0 && answer.probability <= 1),
        market.slug,
      );
      if (!market.resolution) {
        check("independent pools", market.answers.every((answer) => answer.pool > 0), market.slug);
      }
    }
  }
  for (const position of positions) {
    check("shares", position.shares >= -1e-6 && position.sharesYes >= -1e-6 && position.sharesNo >= -1e-6, position.marketId);
  }
  for (const trade of trades) {
    check("trade amount", trade.amount >= -1e-6 && trade.probBefore >= 0 && trade.probBefore <= 1 && trade.probAfter >= 0 && trade.probAfter <= 1);
    check("trade shares", trade.shares >= -1e-6);
  }

  const cash = users.reduce((sum, user) => sum + user.balance, 0);
  const pots = markets.reduce((sum, market) => sum + market.pot, 0);
  check("supply", cash + pots > 0 || users.length === 0, `cash ${cash} pots ${pots}`);

  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`Integrity ok. ${users.length} users, ${markets.length} markets, ${trades.length} trades.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
