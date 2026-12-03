import { describe, expect, it } from "vitest";
import { disputeWindowOpen, marketPhase, priceImpactPoints } from "./lifecycle";

describe("market phase", () => {
  const now = Date.parse("2026-12-03T00:00:00.000Z");
  it("waits for the creator after the close", () => {
    expect(marketPhase("2026-12-01T00:00:00.000Z", null, now)).toBe("awaiting");
    expect(marketPhase("2027-01-01T00:00:00.000Z", null, now)).toBe("open");
    expect(marketPhase("2026-01-01T00:00:00.000Z", "YES", now)).toBe("resolved");
  });
});

describe("dispute window", () => {
  const resolved = "2026-12-01T00:00:00.000Z";
  it("stays open for 48 hours", () => {
    expect(disputeWindowOpen(resolved, Date.parse("2026-12-02T00:00:00.000Z"))).toBe(true);
    expect(disputeWindowOpen(resolved, Date.parse("2026-12-04T00:00:00.000Z"))).toBe(false);
    expect(disputeWindowOpen(null)).toBe(false);
  });
});

describe("price impact", () => {
  it("reports the move in percentage points", () => {
    expect(priceImpactPoints(0.4, 0.46)).toBe(6);
    expect(priceImpactPoints(0.5, 0.47)).toBe(-3);
  });
});
