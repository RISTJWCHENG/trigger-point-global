import { afterEach, describe, expect, it } from "vitest";
import {
  armSwipeClickSuppression,
  consumeSwipeClickSuppression,
  inDockEdgeZone,
  isClearHorizontalSwipe,
  isDockBlockedTag,
  isDockCloseSwipe,
  isDockOpenSwipe,
  isEarlyDockCancel,
  isHorizontallyScrollableSize,
  isTapGesture,
  resetSwipeClickSuppression,
  shouldSuppressClickAfterSwipe,
  SWIPE_CLICK_SUPPRESS_MS,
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

describe("horizontal swipe click suppression", () => {
  afterEach(() => {
    resetSwipeClickSuppression();
  });

  it("treats a 14px mostly-horizontal drag as a click-suppressing swipe", () => {
    expect(isClearHorizontalSwipe(-14, 0)).toBe(true);
    expect(isClearHorizontalSwipe(16, 8)).toBe(true);
    expect(isClearHorizontalSwipe(-13, 0)).toBe(false);
    expect(isClearHorizontalSwipe(-20, 18)).toBe(false);
  });

  it("keeps a short tap below the 10px slop", () => {
    expect(isTapGesture(0, 0)).toBe(true);
    expect(isTapGesture(9, -9)).toBe(true);
    expect(isTapGesture(10, 0)).toBe(false);
    expect(isTapGesture(0, 10)).toBe(false);
  });

  it("suppresses a phone swipe on a card, and always suppresses a dock swipe", () => {
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: false, dx: -18, dy: 2 }),
    ).toBe(true);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: true, phone: true, blockedControl: true, dx: -4, dy: 0 }),
    ).toBe(true);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: false, dx: -6, dy: 1 }),
    ).toBe(false);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: true, dx: -24, dy: 0 }),
    ).toBe(false);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: false, blockedControl: false, dx: -24, dy: 0 }),
    ).toBe(false);
  });

  it("cancels early only for a dock-direction horizontal drag of at least 10px", () => {
    expect(isEarlyDockCancel(-10, 0, "right")).toBe(true);
    expect(isEarlyDockCancel(-12, 4, "right")).toBe(true);
    expect(isEarlyDockCancel(-9, 0, "right")).toBe(false);
    expect(isEarlyDockCancel(12, 0, "right")).toBe(false);
    expect(isEarlyDockCancel(-12, 12, "right")).toBe(false);
    expect(isEarlyDockCancel(10, 0, "left")).toBe(true);
    expect(isEarlyDockCancel(-10, 0, "left")).toBe(false);
    expect(isEarlyDockCancel(12, 0, "right", true)).toBe(true);
    expect(isEarlyDockCancel(-12, 0, "left", true)).toBe(true);
  });

  it("swallows one click inside the suppression window, then lets later clicks through", () => {
    const start = 1_000;
    armSwipeClickSuppression(start, SWIPE_CLICK_SUPPRESS_MS);
    expect(consumeSwipeClickSuppression(start + 20)).toBe(true);
    expect(consumeSwipeClickSuppression(start + 40)).toBe(false);
  });

  it("expires the suppression window without swallowing a later click", () => {
    const start = 2_000;
    armSwipeClickSuppression(start, SWIPE_CLICK_SUPPRESS_MS);
    expect(consumeSwipeClickSuppression(start + SWIPE_CLICK_SUPPRESS_MS + 1)).toBe(false);
  });
});
