import { describe, expect, it } from "vitest";
import { formatClose, formatSignedTp, formatTp, normalizeMoney, outcomeLabel, showsOutcomeBadge } from "./format";

describe("P&L formatting", () => {
  it("turns dust and negative zero into a plain 0.00", () => {
    expect(normalizeMoney(-0.001)).toBe(0);
    expect(normalizeMoney(0.004)).toBe(0);
    expect(formatTp(-0.001)).toBe("0.00");
    expect(formatTp(-0)).toBe("0.00");
    expect(formatSignedTp(-0.004)).toBe("0.00");
    expect(formatSignedTp(0)).toBe("0.00");
  });

  it("prints a year-end close on the UTC calendar", () => {
    expect(formatClose("2027-12-31T23:59:00.000Z", new Date("2026-06-01T00:00:00.000Z"))).toBe("Closes Dec 31, 2027 UTC");
  });

  it("prints a money bucket with a dollar sign and an en dash", () => {
    expect(outcomeLabel("100,000 to 149,999")).toBe("$100,000 – $149,999");
    expect(outcomeLabel("Under 50,000")).toBe("Under $50,000");
    expect(outcomeLabel("250,000 or more")).toBe("$250,000 or more");
    expect(outcomeLabel("$100,000 – $149,999")).toBe("$100,000 – $149,999");
    expect(outcomeLabel("Netflix")).toBe("Netflix");
    expect(outcomeLabel("Below 2")).toBe("Below 2");
    expect(showsOutcomeBadge("NVIDIA")).toBe(true);
    expect(showsOutcomeBadge("A24")).toBe(true);
    expect(showsOutcomeBadge("100,000 to 149,999")).toBe(false);
    expect(showsOutcomeBadge("$100,000 – $149,999")).toBe(false);
    expect(showsOutcomeBadge("Under $50,000")).toBe(false);
    expect(showsOutcomeBadge("2 – 2.5")).toBe(false);
    expect(showsOutcomeBadge("3 or above")).toBe(false);
  });

  it("keeps real gains and losses signed", () => {
    expect(formatSignedTp(12.5)).toBe("+12.50");
    expect(formatSignedTp(-8.2)).toBe("−8.20");
    expect(formatSignedTp(-0.02)).toBe("−0.02");
  });
});
