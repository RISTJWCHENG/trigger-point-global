import { describe, expect, it } from "vitest";
import { initialIndependentPool } from "./independent";
import { binaryProbability, initialBinaryPool, initialMultiPool, multiProbabilities } from "./cpmm";
import { previewBuy } from "./trade-preview";
import type { MarketDetail } from "./types";

function base(partial: Partial<MarketDetail> & Pick<MarketDetail, "type">): MarketDetail {
  return {
    slug: "m",
    question: "Question text here?",
    topic: "Culture",
    probability: 0.5,
    volume: 0,
    traders: 0,
    closeAt: new Date(Date.now() + 86400000).toISOString(),
    createdAt: new Date().toISOString(),
    resolution: null,
    resolutionProb: null,
    creator: { username: "ada", name: "Ada", avatarColor: "#000" },
    answers: [],
    change24h: null,
    spark: [],
    scalar: null,
    id: "m",
    description: "Criteria long enough for a market.",
    poolYes: 100,
    poolNo: 100,
    p: 0.5,
    ante: 100,
    pot: 100,
    liquidity: 100,
    creatorBlocked: false,
    creatorId: "u",
    related: [],
    resolvedAt: null,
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
    ...partial,
  };
}

describe("optimistic trade preview", () => {
  it("raises the binary YES price", () => {
    const pool = initialBinaryPool(100, 0.4);
    const preview = previewBuy(base({ type: "BINARY", poolYes: pool.yes, poolNo: pool.no, p: pool.p, probability: 0.4 }), {
      stake: 20,
      outcome: "YES",
      answerId: "",
    });
    expect(preview?.after).toBeGreaterThan(0.4);
  });

  it("renormalizes categorical siblings so the prices still sum to 1", () => {
    const pools = initialMultiPool(120, [1, 1, 1]).pools;
    const probs = multiProbabilities(pools);
    const preview = previewBuy(
      base({
        type: "MULTIPLE",
        answers: pools.map((pool, index) => ({ id: `a${index}`, text: `A${index}`, pool, probability: probs[index], votes: 0 })),
      }),
      { stake: 30, outcome: "YES", answerId: "a0" },
    );
    const sum = preview?.answersAfter?.reduce((total, row) => total + row.probability, 0) ?? 0;
    expect(preview?.after).toBeGreaterThan(probs[0]);
    expect(sum).toBeCloseTo(1, 6);
    expect(preview?.answersAfter?.[1].probability).toBeLessThan(probs[1]);
  });

  it("moves only the traded independent answer", () => {
    const first = initialIndependentPool(50, 0.8);
    const second = initialIndependentPool(50, 0.7);
    const preview = previewBuy(
      base({
        type: "INDEPENDENT",
        answers: [
          { id: "a0", text: "One", pool: first.yes, probability: binaryProbability(first), votes: 0 },
          { id: "a1", text: "Two", pool: second.yes, probability: binaryProbability(second), votes: 0 },
        ],
      }),
      { stake: 15, outcome: "YES", answerId: "a0" },
    );
    expect(preview?.after).toBeGreaterThan(0.8);
    expect(preview?.answersAfter?.[1].probability).toBeCloseTo(binaryProbability(second), 8);
  });

  it("updates the scalar expected value from the long price", () => {
    const pool = initialBinaryPool(100, 0.4);
    const preview = previewBuy(
      base({
        type: "SCALAR",
        poolYes: pool.yes,
        poolNo: pool.no,
        p: pool.p,
        probability: 0.4,
        scalar: { low: 0, high: 10, estimate: 4, unit: "%", label: "Rate" },
      }),
      { stake: 20, outcome: "YES", answerId: "" },
    );
    expect(preview?.estimateAfter).toBeGreaterThan(4);
  });
});
