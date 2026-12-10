import { describe, expect, it } from "vitest";
import { chartHistory } from "./chart-history";

describe("chart history", () => {
  it("draws the Starship move instead of a flat last price", () => {
    const points = chartHistory({
      type: "BINARY",
      ante: 100,
      p: 0.5,
      createdAt: 1_700_000_000_000,
      probability: 0.39,
      answers: [],
      trades: [{ at: 1_700_000_100_000, outcome: "NO", side: "BUY", amount: 24, shares: 0 }],
    });
    expect(points.length).toBe(2);
    expect(points[0].p).toBeGreaterThan(0.49);
    expect(points[1].p).toBeLessThan(0.42);
    expect(points[1].snapshot.YES).toBeCloseTo(points[1].p, 6);
  });

  it("moves the traded Bitcoin bucket and the other buckets with it", () => {
    const answers = [
      { id: "a0", text: "Under 50,000" },
      { id: "a1", text: "50,000 to 99,999" },
      { id: "a2", text: "100,000 to 149,999" },
      { id: "a3", text: "150,000 to 249,999" },
      { id: "a4", text: "250,000 or more" },
    ];
    const points = chartHistory({
      type: "NUMERIC",
      ante: 100,
      p: 0.5,
      createdAt: 1_700_000_000_000,
      probability: 0.85,
      answers,
      trades: [
        { at: 1_700_000_100_000, outcome: "100,000 to 149,999", side: "BUY", amount: 27, shares: 0 },
        { at: 1_700_000_200_000, outcome: "100,000 to 149,999", side: "BUY", amount: 10, shares: 0 },
        { at: 1_700_000_300_000, outcome: "100,000 to 149,999", side: "BUY", amount: 50, shares: 0 },
      ],
    });
    expect(points[0].snapshot.a2).toBeCloseTo(0.2, 2);
    expect(points[points.length - 1].snapshot.a2).toBeGreaterThan(0.7);
    expect(points[points.length - 1].snapshot.a0).toBeLessThan(points[0].snapshot.a0);
  });
});
