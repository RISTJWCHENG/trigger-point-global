import { describe, expect, it } from "vitest";
import { safeNext } from "./client";

describe("safeNext", () => {
  it("keeps a same-origin relative path, including a market return", () => {
    expect(safeNext("/market/gta-vi-october-2027")).toBe("/market/gta-vi-october-2027");
    expect(safeNext("/portfolio")).toBe("/portfolio");
    expect(safeNext("/?fy=0")).toBe("/?fy=0");
  });

  it("falls back to home when next is missing or not a safe relative path", () => {
    expect(safeNext(null)).toBe("/");
    expect(safeNext(undefined)).toBe("/");
    expect(safeNext("")).toBe("/");
    expect(safeNext("https://evil.example/phish")).toBe("/");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("market/gta-vi-october-2027")).toBe("/");
  });
});
