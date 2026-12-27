import { describe, expect, it } from "vitest";
import { formatScalarMeasure, formatScalarNote, formatScalarValue, parseScalarNote, scalarEstimate, scalarLongProb, scalarSideLabel } from "./scalar";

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
  });
});
