import { describe, expect, it } from "vitest";
import { parseMobileNavPosition } from "./mobile-nav";

describe("parseMobileNavPosition", () => {
  it("defaults unknown or empty values to right", () => {
    expect(parseMobileNavPosition(null)).toBe("right");
    expect(parseMobileNavPosition("")).toBe("right");
    expect(parseMobileNavPosition("top")).toBe("right");
  });

  it("keeps right and left, and maps a stored bottom value to right", () => {
    expect(parseMobileNavPosition("right")).toBe("right");
    expect(parseMobileNavPosition("left")).toBe("left");
    expect(parseMobileNavPosition("bottom")).toBe("right");
  });
});
