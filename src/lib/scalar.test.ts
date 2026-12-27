import { describe, expect, it } from "vitest";
import { formatScalarMeasure, formatScalarNote, formatScalarValue, parseScalarNote, scalarChartValue, scalarEstimate, scalarLongProb, scalarSideLabel, scalarTicks, tradeOutcomeLabel } from "./scalar";

describe("scalar range", () => {
  it("maps a long price onto the settlement range", () => {
    expect(scalarEstimate(0.5, 0, 6)).toBeCloseTo(3, 8);
    expect(scalarLongProb(2.8, 0, 6)).toBeCloseTo(2.8 / 6, 8);
    expect(scalarEstimate(1.4, 0, 6)).toBeCloseTo(6, 8);
  });

  it("round-trips bounds through the stored note", () => {
    const note = formatScalarNote({ label: "Rate", unit: "%", low: 0, high: 6 });
    expect(parseScalarNote(note)).toEqual({ label: "Rate", unit: "%", low: 0, high: 6 });
    expect(parseScalarNote("Value|%")).toBeNull();
  });

  it("formats an estimate and names Higher and Lower", () => {
    expect(formatScalarValue(91.65993508227652)).toBe("91.66");
    expect(formatScalarValue(80000)).toBe("80k");
    expect(formatScalarMeasure(7.11, "launches")).toBe("7.11 launches");
    expect(formatScalarMeasure(150460.42, "USD")).toBe("150.5k USD");
    expect(formatScalarMeasure(0, "launches")).toBe("0 launches");
    expect(formatScalarMeasure(7.11, "%")).toBe("7.11%");
    expect(scalarSideLabel("YES")).toBe("Higher");
    expect(scalarSideLabel("NO")).toBe("Lower");
    expect(tradeOutcomeLabel("SCALAR", "YES")).toBe("Higher");
    expect(tradeOutcomeLabel("SCALAR", "NO")).toBe("Lower");
    expect(tradeOutcomeLabel("BINARY", "YES")).toBe("YES");
  });

  it("maps stored chart points onto the unit range and labels even ticks", () => {
    expect(scalarChartValue(0.237, 7.11, 0, 30)).toBeCloseTo(7.11, 8);
    expect(scalarChartValue(0.237, 0.237, 0, 30)).toBeCloseTo(7.11, 8);
    expect(scalarChartValue(0.4, 70, 50, 100)).toBeCloseTo(70, 8);
    expect(scalarTicks(0, 30)).toEqual([0, 7.5, 15, 22.5, 30]);
  });
});
