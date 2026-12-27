import { describe, expect, it } from "vitest";
import { parseMobileNavPosition } from "./mobile-nav";

describe("parseMobileNavPosition", () => {
  it("defaults unknown or empty values to right", () => {
    expect(parseMobileNavPosition(null)).toBe("right");
    expect(parseMobileNavPosition("")).toBe("right");
    expect(parseMobileNavPosition("top")).toBe("right");
  });

  it("keeps right, left, and bottom", () => {
    expect(parseMobileNavPosition("right")).toBe("right");
    expect(parseMobileNavPosition("left")).toBe("left");
    expect(parseMobileNavPosition("bottom")).toBe("bottom");
  });
});
