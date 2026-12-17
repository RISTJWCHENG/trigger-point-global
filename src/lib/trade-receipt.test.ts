import { describe, expect, it } from "vitest";
import { parseBuyReceipt } from "./trade-receipt";

describe("parseBuyReceipt", () => {
  it("reads a binary receipt that has no balance yet", () => {
    expect(parseBuyReceipt("12.5|0.62")).toEqual({ shares: 12.5, probAfter: 0.62, balance: null, trading: null });
  });

  it("reads the balance stamped by charge", () => {
    expect(parseBuyReceipt("12.5|0.62|bal:950")).toEqual({ shares: 12.5, probAfter: 0.62, balance: 950, trading: null });
    expect(parseBuyReceipt("12.5|0.62|tbal:40")).toEqual({ shares: 12.5, probAfter: 0.62, balance: null, trading: 40 });
    expect(parseBuyReceipt("12.5|0.62|bal:900|tbal:40")).toMatchObject({ balance: 900, trading: 40 });
    expect(parseBuyReceipt("4|0.71|bal:880.5")).toMatchObject({ balance: 880.5 });
  });

  it("does not treat a numeric answer label as the balance", () => {
    expect(parseBuyReceipt("3|0.4|2027")).toEqual({ shares: 3, probAfter: 0.4, balance: null, trading: null });
    expect(parseBuyReceipt("3|0.4|2027|bal:770|tbal:10")).toEqual({ shares: 3, probAfter: 0.4, balance: 770, trading: 10 });
  });

  it("ignores a balance tag that is not a number", () => {
    expect(parseBuyReceipt("3|0.4|Yes|bal:")).toMatchObject({ balance: null });
  });
});
