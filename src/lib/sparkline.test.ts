import { describe, expect, it } from "vitest";
import { binarySpark, sparkPath, sparkY } from "./sparkline";

describe("binary sparkline", () => {
  const now = 1_796_869_110_627;

  it("keeps canister points from the last 7 days and drops older ones except the anchor", () => {
    const spark = binarySpark(
      [
        { t: now - 8 * 86_400_000, p: 0.2 },
        { t: now - 60_000, p: 0.8 },
        { t: now, p: 0.8620689655172413 },
      ],
      0.8620689655172413,
      now,
    );
    expect(spark[0]).toBeCloseTo(0.2, 6);
    expect(spark[1]).toBeCloseTo(0.8, 6);
    expect(spark[2]).toBeCloseTo(0.8620689655172413, 6);
  });

  it("draws a flat line at the current probability when history is missing or a single point", () => {
    expect(binarySpark([], 0.63, now)).toEqual([0.63, 0.63]);
    expect(binarySpark([{ t: now, p: 0.4058276855647093 }], 0.4058276855647093, now)).toEqual([
      0.4058276855647093,
      0.4058276855647093,
    ]);
  });

  it("places 86% above 63%, and neither on the bottom of a 0–1 scale", () => {
    const high = sparkY(0.86);
    const mid = sparkY(0.63);
    const floor = sparkY(0);
    expect(high).toBeLessThan(mid);
    expect(mid).toBeLessThan(floor);
    expect(high).toBeLessThan(50);
    expect(floor).toBeGreaterThan(120);
    const flat = sparkPath([0.8620689655172413, 0.8620689655172413]);
    const y = Number(flat.match(/,(\d+\.?\d*)/)?.[1]);
    expect(y).toBeCloseTo(sparkY(0.8620689655172413), 0);
    expect(y).toBeLessThan(40);
  });
});
