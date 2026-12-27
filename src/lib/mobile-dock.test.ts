import { describe, expect, it } from "vitest";
import {
  inDockEdgeZone,
  isDockBlockedTag,
  isDockCloseSwipe,
  isDockOpenSwipe,
  isHorizontallyScrollableSize,
} from "./mobile-dock";

describe("mobile dock gestures", () => {
  it("treats the right 88px as the thumb trigger zone", () => {
    expect(inDockEdgeZone(302, 390)).toBe(true);
    expect(inDockEdgeZone(301, 390)).toBe(false);
    expect(inDockEdgeZone(272, 360)).toBe(true);
  });

  it("treats the left 88px as the left-handed thumb trigger zone", () => {
    expect(inDockEdgeZone(88, 390, "left")).toBe(true);
    expect(inDockEdgeZone(89, 390, "left")).toBe(false);
  });

  it("opens only on a clearly horizontal left swipe of at least 36px", () => {
    expect(isDockOpenSwipe(-36, 0)).toBe(true);
    expect(isDockOpenSwipe(-40, 20)).toBe(true);
    expect(isDockOpenSwipe(-35, 0)).toBe(false);
    expect(isDockOpenSwipe(-40, 30)).toBe(false);
    expect(isDockOpenSwipe(40, 0)).toBe(false);
  });

  it("opens the left dock on a clearly horizontal right swipe of at least 36px", () => {
    expect(isDockOpenSwipe(36, 0, "left")).toBe(true);
    expect(isDockOpenSwipe(40, 20, "left")).toBe(true);
    expect(isDockOpenSwipe(35, 0, "left")).toBe(false);
    expect(isDockOpenSwipe(-40, 0, "left")).toBe(false);
  });

  it("closes on a clearly horizontal right swipe of at least 30px", () => {
    expect(isDockCloseSwipe(30, 0)).toBe(true);
    expect(isDockCloseSwipe(36, 10)).toBe(true);
    expect(isDockCloseSwipe(29, 0)).toBe(false);
    expect(isDockCloseSwipe(40, 30)).toBe(false);
    expect(isDockCloseSwipe(-40, 0)).toBe(false);
  });

  it("closes the left dock on a clearly horizontal left swipe of at least 30px", () => {
    expect(isDockCloseSwipe(-30, 0, "left")).toBe(true);
    expect(isDockCloseSwipe(-36, 10, "left")).toBe(true);
    expect(isDockCloseSwipe(-29, 0, "left")).toBe(false);
    expect(isDockCloseSwipe(40, 0, "left")).toBe(false);
  });

  it("treats a strip as horizontally scrollable when content exceeds the box", () => {
    expect(isHorizontallyScrollableSize(420, 390)).toBe(true);
    expect(isHorizontallyScrollableSize(392, 390)).toBe(false);
  });

  it("blocks gestures that start on fields, sliders, or charts", () => {
    expect(isDockBlockedTag("INPUT", null)).toBe(true);
    expect(isDockBlockedTag("textarea", null)).toBe(true);
    expect(isDockBlockedTag("SELECT", null)).toBe(true);
    expect(isDockBlockedTag("DIV", "slider")).toBe(true);
    expect(isDockBlockedTag("BUTTON", null)).toBe(false);
  });
});
