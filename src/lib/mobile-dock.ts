export const DOCK_EDGE_PX = 112;
export const DOCK_OPEN_DX = 36;
export const DOCK_CLOSE_DX = 30;
export const DOCK_HORIZONTAL_RATIO = 1.15;
export const DOCK_SCROLL_SLACK = 2;
export const DOCK_EARLY_DX = 10;
export const SWIPE_CLICK_DX = 10;
export const SWIPE_CLICK_RATIO = 1.2;
export const SWIPE_CLICK_SUPPRESS_MS = 650;
export const TAP_SLOP_PX = 10;
export const SWIPE_CANCEL_DX = 6;

export type DockSide = "right" | "left";
export type OpenDockSwipeAction = "keep" | "close";

/** Thumb zone on the dock edge. */
export function inDockEdgeZone(clientX: number, innerWidth: number, side: DockSide = "right", edgePx = DOCK_EDGE_PX) {
  return side === "left" ? clientX <= edgePx : clientX >= innerWidth - edgePx;
}

function isHorizontalSwipe(dx: number, dy: number) {
  return Math.abs(dx) > Math.abs(dy) * DOCK_HORIZONTAL_RATIO;
}

/** Swipe that should open the dock. `dx` is currentX − startX. */
export function isDockOpenSwipe(dx: number, dy: number, side: DockSide = "right") {
  if (!isHorizontalSwipe(dx, dy)) return false;
  return side === "left" ? dx >= DOCK_OPEN_DX : dx <= -DOCK_OPEN_DX;
}

/** Inward swipe while the dock is already open. Same direction as opening. */
export function isDockInwardSwipe(dx: number, dy: number, side: DockSide = "right") {
  return isDockOpenSwipe(dx, dy, side);
}

/** Swipe that should close the dock. `dx` is currentX − startX. */
export function isDockCloseSwipe(dx: number, dy: number, side: DockSide = "right") {
  if (!isHorizontalSwipe(dx, dy)) return false;
  return side === "left" ? dx <= -DOCK_CLOSE_DX : dx >= DOCK_CLOSE_DX;
}

/** While the menu is open, an inward swipe keeps it open and an outward swipe closes it. */
export function openDockSwipeAction(dx: number, dy: number, side: DockSide = "right"): OpenDockSwipeAction | null {
  if (isDockInwardSwipe(dx, dy, side)) return "keep";
  if (isDockCloseSwipe(dx, dy, side)) return "close";
  return null;
}

export function isHorizontallyScrollableSize(scrollWidth: number, clientWidth: number) {
  return scrollWidth > clientWidth + DOCK_SCROLL_SLACK;
}

export function isDockBlockedTag(tagName: string, role: string | null) {
  const tag = tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return role === "slider";
}

/** Peak displacement from the gesture origin, including recoil. */
export function nextGestureMax(start: number, current: number, previousMax: number) {
  return Math.max(previousMax, Math.abs(current - start));
}

/** Horizontal movement large enough that a trailing click should not follow a link. */
export function isClearHorizontalSwipe(dx: number, dy: number, minDx = SWIPE_CLICK_DX, ratio = SWIPE_CLICK_RATIO) {
  return Math.abs(dx) >= minDx && Math.abs(dx) > Math.abs(dy) * ratio;
}

/** Any phone drag whose peak horizontal travel reaches the tap slop. */
export function isSwipeDrag(maxAbsDx: number, slop = TAP_SLOP_PX) {
  return maxAbsDx >= slop;
}

export function isTapGesture(maxAbsDx: number, maxAbsDy: number, slop = TAP_SLOP_PX) {
  return maxAbsDx < slop && maxAbsDy < slop;
}

function isDockSwipeDirection(dx: number, side: DockSide, closing: boolean) {
  if (closing) return side === "left" ? dx < 0 : dx > 0;
  return side === "left" ? dx > 0 : dx < 0;
}

/** Early dock-direction movement that should cancel touchmove before the open/close threshold. */
export function isEarlyDockCancel(dx: number, dy: number, side: DockSide = "right", closing = false) {
  if (Math.abs(dx) < DOCK_EARLY_DX) return false;
  if (!(Math.abs(dx) > Math.abs(dy) * SWIPE_CLICK_RATIO)) return false;
  return isDockSwipeDirection(dx, side, closing);
}

/** While the menu is open, cancel early horizontal movement in either direction. */
export function isEarlyOpenDockCancel(dx: number, dy: number, side: DockSide = "right") {
  return isEarlyDockCancel(dx, dy, side, false) || isEarlyDockCancel(dx, dy, side, true);
}

export function shouldSuppressClickAfterSwipe(input: {
  dockSwipe: boolean;
  phone: boolean;
  blockedControl: boolean;
  maxAbsDx: number;
  dx?: number;
  dy?: number;
}) {
  if (input.dockSwipe) return true;
  if (!input.phone || input.blockedControl) return false;
  if (isSwipeDrag(input.maxAbsDx)) return true;
  if (input.dx != null && input.dy != null) return isClearHorizontalSwipe(input.dx, input.dy);
  return false;
}

export function shouldArmSuppressionOnCancel(input: {
  startedWhileOpen: boolean;
  startedOnBackdrop: boolean;
  maxAbsDx: number;
  suppressThisGesture: boolean;
}) {
  if (input.startedWhileOpen || input.startedOnBackdrop || input.suppressThisGesture) return true;
  return input.maxAbsDx >= SWIPE_CANCEL_DX;
}

/**
 * While suppression is armed, only a genuine tap on the open dock/drawer or its
 * backdrop may proceed. Card clicks, trailing swipe clicks, and ghost clicks stay blocked.
 */
export function shouldAllowClickThroughSuppression(input: {
  armed: boolean;
  tap: boolean;
  insideDock: boolean;
  onBackdrop: boolean;
}) {
  if (!input.armed) return true;
  return input.tap && (input.insideDock || input.onBackdrop);
}

let swipeClickSuppressUntil = 0;
let lastGestureWasTap = true;

export function armSwipeClickSuppression(now = Date.now(), windowMs = SWIPE_CLICK_SUPPRESS_MS) {
  swipeClickSuppressUntil = now + windowMs;
}

export function noteSwipeGestureResult(tap: boolean) {
  lastGestureWasTap = tap;
}

export function swipeGestureWasTap() {
  return lastGestureWasTap;
}

/** True while the suppression window is open. Does not consume the window. */
export function consumeSwipeClickSuppression(now = Date.now()) {
  if (swipeClickSuppressUntil === 0) return false;
  if (now > swipeClickSuppressUntil) {
    swipeClickSuppressUntil = 0;
    return false;
  }
  return true;
}

export function swipeClickSuppressionArmed(now = Date.now()) {
  return swipeClickSuppressUntil !== 0 && now <= swipeClickSuppressUntil;
}

export function resetSwipeClickSuppression() {
  swipeClickSuppressUntil = 0;
  lastGestureWasTap = true;
}
