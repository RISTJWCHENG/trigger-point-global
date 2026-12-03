import { describe, expect, it } from "vitest";
import { brierScore, dateBuckets, nextStreak, previousUtcDay, shouldAlertSaver, valueBuckets } from "./desk";

describe("numeric buckets", () => {
  it("builds a distribution from sorted edges, ignoring duplicates", () => {
    expect(valueBuckets([3, 2, 2, 2.5])).toEqual(["Below 2", "2 – 2.5", "2.5 – 3", "3 or above"]);
  });

  it("builds date ranges in calendar order", () => {
    expect(dateBuckets(["2027-06-01", "2027-03-01"])).toEqual([
      "Before 2027-03-01",
      "2027-03-01 – 2027-06-01",
      "2027-06-01 or later",
    ]);
  });
});

describe("streaks", () => {
  it("restarts after a gap and does not pay twice on the same day", () => {
    expect(nextStreak(4, "2026-11-25", "2026-11-27")).toEqual({ streak: 1, award: true });
    expect(nextStreak(4, "2026-11-26", "2026-11-27")).toEqual({ streak: 5, award: true });
    expect(nextStreak(5, "2026-11-27", "2026-11-27")).toEqual({ streak: 5, award: false });
    expect(previousUtcDay("2026-03-01")).toBe("2026-02-28");
  });
});

describe("brier score and saver alerts", () => {
  it("scores perfect forecasts at zero and coin flips at 0.25", () => {
    expect(brierScore([])).toBeNull();
    expect(brierScore([{ forecast: 1, outcome: 1 }, { forecast: 0, outcome: 0 }])).toBe(0);
    expect(brierScore([{ forecast: 0.5, outcome: 1 }])).toBeCloseTo(0.25);
  });

  it("alerts when a saved market moves at least 10 points", () => {
    expect(shouldAlertSaver(0.42, 0.53)).toBe(true);
    expect(shouldAlertSaver(0.42, 0.5)).toBe(false);
  });
});
