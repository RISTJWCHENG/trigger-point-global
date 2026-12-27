import { describe, expect, it } from "vitest";
import { binaryProbability } from "./cpmm";
import { buyIndependent, independentPool, initialIndependentPool, parseIndependentSide, sellIndependent } from "./independent";

describe("independent submarkets", () => {
  it("opens at the requested price without forcing sibling prices to sum to 1", () => {
    const first = initialIndependentPool(50, 0.8);
    const second = initialIndependentPool(50, 0.7);
    expect(binaryProbability(first)).toBeCloseTo(0.8, 6);
    expect(binaryProbability(second)).toBeCloseTo(0.7, 6);
    expect(binaryProbability(first) + binaryProbability(second)).toBeGreaterThan(1);
  });

  it("moves only the traded answer and round-trips a sale", () => {
    const opened = initialIndependentPool(80, 0.4);
    const bought = buyIndependent(opened.yes, binaryProbability(opened), "YES", 20);
    expect(bought.probAfter).toBeGreaterThan(0.4);
    const sold = sellIndependent(bought.pool.yes, bought.probAfter, "YES", bought.shares);
    expect(sold.proceeds).toBeCloseTo(20, 4);
    expect(sold.probAfter).toBeCloseTo(0.4, 4);
  });

  it("reconstructs the NO reserve from the stored YES reserve and price", () => {
    const opened = initialIndependentPool(60, 0.25);
    const rebuilt = independentPool(opened.yes, binaryProbability(opened));
    expect(rebuilt.no).toBeCloseTo(opened.no, 8);
  });

  it("reads a bare answer id as YES", () => {
    expect(parseIndependentSide("a1")).toEqual({ answerId: "a1", outcome: "YES" });
    expect(parseIndependentSide("a1:NO")).toEqual({ answerId: "a1", outcome: "NO" });
  });
});
