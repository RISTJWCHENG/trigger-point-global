import { describe, expect, it } from "vitest";
import { mobileLayoutHint, parseMobileLayoutMode } from "./mobile-layout";

describe("parseMobileLayoutMode", () => {
  it("defaults unknown or empty values to classic", () => {
    expect(parseMobileLayoutMode(null)).toBe("classic");
    expect(parseMobileLayoutMode("")).toBe("classic");
    expect(parseMobileLayoutMode("dock")).toBe("classic");
  });

  it("keeps classic and minimal", () => {
    expect(parseMobileLayoutMode("classic")).toBe("classic");
    expect(parseMobileLayoutMode("minimal")).toBe("minimal");
  });
});

describe("mobileLayoutHint", () => {
  it("names the active swipe edge", () => {
    expect(mobileLayoutHint("right")).toBe("Swipe from right edge for menu");
    expect(mobileLayoutHint("left")).toBe("Swipe from left edge for menu");
  });
});
