import { readFileSync } from "fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  armSwipeClickSuppression,
  consumeSwipeClickSuppression,
  inDockEdgeZone,
  isClearHorizontalSwipe,
  isDockBlockedTag,
  isDockCloseSwipe,
  isDockInwardSwipe,
  isDockOpenSwipe,
  isEarlyDockCancel,
  isEarlyOpenDockCancel,
  isHorizontallyScrollableSize,
  isSwipeDrag,
  isTapGesture,
  nextGestureMax,
  noteSwipeGestureResult,
  openDockSwipeAction,
  resetSwipeClickSuppression,
  shouldAllowClickThroughSuppression,
  shouldArmSuppressionOnCancel,
  shouldSuppressClickAfterSwipe,
  swipeClickSuppressionArmed,
  swipeGestureWasTap,
  SWIPE_CANCEL_DX,
  SWIPE_CLICK_SUPPRESS_MS,
} from "./mobile-dock";

describe("mobile dock gestures", () => {
  it("treats the right 112px as the thumb trigger zone", () => {
    expect(inDockEdgeZone(278, 390)).toBe(true);
    expect(inDockEdgeZone(277, 390)).toBe(false);
    expect(inDockEdgeZone(248, 360)).toBe(true);
  });

  it("treats the left 112px as the left-handed thumb trigger zone", () => {
    expect(inDockEdgeZone(112, 390, "left")).toBe(true);
    expect(inDockEdgeZone(113, 390, "left")).toBe(false);
  });

  it("opens only on a clearly horizontal left swipe of at least 36px", () => {
    expect(isDockOpenSwipe(-36, 0)).toBe(true);
    expect(isDockOpenSwipe(-40, 20)).toBe(true);
    expect(isDockOpenSwipe(-40, 32)).toBe(true);
    expect(isDockOpenSwipe(-35, 0)).toBe(false);
    expect(isDockOpenSwipe(-40, 36)).toBe(false);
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
    expect(isDockCloseSwipe(40, 36)).toBe(false);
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

  it("leaves the phone edge clear, with no handle or pill chrome", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const dock = readFileSync("src/components/mobile-dock.tsx", "utf8");
    expect(css).not.toContain("mobile-dock-handle");
    expect(css).not.toContain("mobile-dock-pill");
    expect(dock).not.toContain("mobile-dock-handle");
    expect(dock).not.toContain("mobile-dock-pill");
  });

  it("disables native backdrop gestures while the menu is open", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\.mobile-dock-backdrop\s*\{[^}]*touch-action:\s*none;/s);
  });

  it("blocks gestures that start on fields, sliders, or charts", () => {
    expect(isDockBlockedTag("INPUT", null)).toBe(true);
    expect(isDockBlockedTag("textarea", null)).toBe(true);
    expect(isDockBlockedTag("SELECT", null)).toBe(true);
    expect(isDockBlockedTag("DIV", "slider")).toBe(true);
    expect(isDockBlockedTag("BUTTON", null)).toBe(false);
  });
});

describe("open dock repeated swipes", () => {
  it("keeps the right dock open on a second or third left swipe", () => {
    expect(isDockInwardSwipe(-36, 0)).toBe(true);
    expect(openDockSwipeAction(-40, 8, "right")).toBe("keep");
    expect(openDockSwipeAction(-48, 4, "right")).toBe("keep");
    expect(openDockSwipeAction(40, 0, "right")).toBe("close");
  });

  it("keeps the left dock open on a second right swipe", () => {
    expect(isDockInwardSwipe(36, 0, "left")).toBe(true);
    expect(openDockSwipeAction(40, 8, "left")).toBe("keep");
    expect(openDockSwipeAction(-40, 0, "left")).toBe("close");
  });

  it("cancels early horizontal movement in either direction while the menu is open", () => {
    expect(isEarlyOpenDockCancel(-10, 0, "right")).toBe(true);
    expect(isEarlyOpenDockCancel(12, 0, "right")).toBe(true);
    expect(isEarlyOpenDockCancel(10, 0, "left")).toBe(true);
    expect(isEarlyOpenDockCancel(-12, 0, "left")).toBe(true);
    expect(isEarlyOpenDockCancel(-9, 0, "right")).toBe(false);
  });
});

describe("horizontal swipe click suppression", () => {
  afterEach(() => {
    resetSwipeClickSuppression();
  });

  it("treats a 10px peak horizontal drag as a click-suppressing swipe", () => {
    expect(isSwipeDrag(10)).toBe(true);
    expect(isSwipeDrag(9)).toBe(false);
    expect(isClearHorizontalSwipe(-14, 0)).toBe(true);
    expect(isClearHorizontalSwipe(16, 8)).toBe(true);
  });

  it("keeps a short tap below the 10px slop", () => {
    expect(isTapGesture(0, 0)).toBe(true);
    expect(isTapGesture(9, 9)).toBe(true);
    expect(isTapGesture(3, 4)).toBe(true);
    expect(isTapGesture(10, 0)).toBe(false);
    expect(isTapGesture(0, 10)).toBe(false);
  });

  it("tracks peak horizontal travel through a diagonal arc or recoil", () => {
    expect(nextGestureMax(100, 76, 0)).toBe(24);
    expect(nextGestureMax(100, 94, 22)).toBe(22);
  });

  it("suppresses diagonal, recoil, and short phone drags, and keeps a normal tap", () => {
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: false, maxAbsDx: 24, dx: -24, dy: 24 }),
    ).toBe(true);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: false, maxAbsDx: 16, dx: -16, dy: -18 }),
    ).toBe(true);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: false, maxAbsDx: 22, dx: -6, dy: 1 }),
    ).toBe(true);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: false, maxAbsDx: 11, dx: -11, dy: 2 }),
    ).toBe(true);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: false, maxAbsDx: 3, dx: -3, dy: 4 }),
    ).toBe(false);
  });

  it("suppresses a phone swipe on a card, and always suppresses a dock swipe", () => {
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: false, maxAbsDx: 18, dx: -18, dy: 2 }),
    ).toBe(true);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: true, phone: true, blockedControl: true, maxAbsDx: 4, dx: -4, dy: 0 }),
    ).toBe(true);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: false, maxAbsDx: 6, dx: -6, dy: 1 }),
    ).toBe(false);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: true, blockedControl: true, maxAbsDx: 24, dx: -24, dy: 0 }),
    ).toBe(false);
    expect(
      shouldSuppressClickAfterSwipe({ dockSwipe: false, phone: false, blockedControl: false, maxAbsDx: 24, dx: -24, dy: 0 }),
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

  it("uses a 650ms suppression window", () => {
    expect(SWIPE_CLICK_SUPPRESS_MS).toBe(650);
  });

  it("keeps swallowing clicks for the rest of the suppression window", () => {
    const start = 1_000;
    armSwipeClickSuppression(start, SWIPE_CLICK_SUPPRESS_MS);
    expect(swipeClickSuppressionArmed(start + 20)).toBe(true);
    expect(consumeSwipeClickSuppression(start + 20)).toBe(true);
    expect(consumeSwipeClickSuppression(start + 40)).toBe(true);
    expect(swipeClickSuppressionArmed(start + 40)).toBe(true);
  });

  it("does not let a later synthetic click through after one swallowed click", () => {
    const start = 3_000;
    armSwipeClickSuppression(start, SWIPE_CLICK_SUPPRESS_MS);
    expect(consumeSwipeClickSuppression(start + 10)).toBe(true);
    expect(consumeSwipeClickSuppression(start + 320)).toBe(true);
  });

  it("expires the suppression window without swallowing a later click", () => {
    const start = 2_000;
    armSwipeClickSuppression(start, SWIPE_CLICK_SUPPRESS_MS);
    expect(consumeSwipeClickSuppression(start + SWIPE_CLICK_SUPPRESS_MS + 1)).toBe(false);
  });

  it("lets a genuine tap inside the open dock through immediately after a swipe", () => {
    noteSwipeGestureResult(true);
    expect(
      shouldAllowClickThroughSuppression({ armed: true, tap: true, insideDock: true, onBackdrop: false }),
    ).toBe(true);
    expect(swipeGestureWasTap()).toBe(true);
  });

  it("blocks a trailing or ghost click on a market card after an open-menu swipe", () => {
    noteSwipeGestureResult(false);
    expect(
      shouldAllowClickThroughSuppression({ armed: true, tap: false, insideDock: false, onBackdrop: true }),
    ).toBe(false);
    expect(
      shouldAllowClickThroughSuppression({ armed: true, tap: false, insideDock: false, onBackdrop: false }),
    ).toBe(false);
  });

  it("lets a backdrop tap close the menu, then blocks the delayed ghost click", () => {
    expect(
      shouldAllowClickThroughSuppression({ armed: true, tap: true, insideDock: false, onBackdrop: true }),
    ).toBe(true);
    noteSwipeGestureResult(false);
    expect(
      shouldAllowClickThroughSuppression({ armed: true, tap: false, insideDock: false, onBackdrop: false }),
    ).toBe(false);
  });

  it("arms suppression when a cancelled gesture started on the open menu or moved sideways", () => {
    expect(SWIPE_CANCEL_DX).toBe(6);
    expect(
      shouldArmSuppressionOnCancel({
        startedWhileOpen: true,
        startedOnBackdrop: false,
        maxAbsDx: 0,
        suppressThisGesture: false,
      }),
    ).toBe(true);
    expect(
      shouldArmSuppressionOnCancel({
        startedWhileOpen: false,
        startedOnBackdrop: true,
        maxAbsDx: 1,
        suppressThisGesture: false,
      }),
    ).toBe(true);
    expect(
      shouldArmSuppressionOnCancel({
        startedWhileOpen: false,
        startedOnBackdrop: false,
        maxAbsDx: 6,
        suppressThisGesture: false,
      }),
    ).toBe(true);
    expect(
      shouldArmSuppressionOnCancel({
        startedWhileOpen: false,
        startedOnBackdrop: false,
        maxAbsDx: 5,
        suppressThisGesture: false,
      }),
    ).toBe(false);
  });
});
