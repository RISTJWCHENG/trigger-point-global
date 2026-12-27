import { describe, expect, it } from "vitest";
import { alertCrossed, marketBrief, resolutionConfidence } from "./brief";

describe("market brief", () => {
  const now = Date.parse("2026-11-27T12:00:00.000Z");
  it("names the largest fill when the day moved the price", () => {
    const brief = marketBrief({
      now,
      comments: [],
      trades: [
        { amount: 80, outcome: "YES", side: "BUY", createdAt: "2026-11-27T08:00:00.000Z", probBefore: 0.4, probAfter: 0.48 },
        { amount: 12, outcome: "NO", side: "BUY", createdAt: "2026-11-27T09:00:00.000Z", probBefore: 0.48, probAfter: 0.46 },
      ],
    });
    expect(brief.headline).toContain("80 TP");
    expect(brief.largest?.outcome).toBe("YES");
    expect(brief.lastMoveHours).toBeGreaterThan(0);
    expect(brief.kind).toBe("move");
  });

  it("names Higher and Lower on a scalar fill", () => {
    const brief = marketBrief({
      now,
      comments: [],
      marketType: "SCALAR",
      trades: [{ amount: 40, outcome: "YES", side: "BUY", createdAt: "2026-11-27T08:00:00.000Z", probBefore: 0.2, probAfter: 0.22 }],
    });
    expect(brief.headline).toContain("buy Higher");
    expect(brief.headline).not.toContain("buy YES");
  });
});

describe("alerts and confidence", () => {
  it("fires only when the price crosses the threshold", () => {
    expect(alertCrossed("above", 0.6, 0.55, 0.62)).toBe(true);
    expect(alertCrossed("above", 0.6, 0.61, 0.7)).toBe(false);
    expect(alertCrossed("below", 0.3, 0.34, 0.28)).toBe(true);
  });

  it("calls a deep, calm book Deep and a thin one Thin", () => {
    expect(resolutionConfidence({ hoursToClose: 400, liquidity: 400, volume: 200, spread: 0.02 }).label).toBe("Deep");
    expect(resolutionConfidence({ hoursToClose: 5, liquidity: 20, volume: 800, spread: 0.18 }).label).toBe("Thin");
  });
});
