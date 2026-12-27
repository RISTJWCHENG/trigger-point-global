export const DOCK_EDGE_PX = 88;
export const DOCK_OPEN_DX = 36;
export const DOCK_CLOSE_DX = 30;
export const DOCK_HORIZONTAL_RATIO = 1.4;
export const DOCK_SCROLL_SLACK = 2;
export const DOCK_EARLY_DX = 10;
export const SWIPE_CLICK_DX = 14;
export const SWIPE_CLICK_RATIO = 1.2;
export const SWIPE_CLICK_SUPPRESS_MS = 450;
export const TAP_SLOP_PX = 10;

export type DockSide = "right" | "left";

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

/** Swipe that should close the dock. `dx` is currentX − startX. */
export function isDockCloseSwipe(dx: number, dy: number, side: DockSide = "right") {
  if (!isHorizontalSwipe(dx, dy)) return false;
  return side === "left" ? dx <= -DOCK_CLOSE_DX : dx >= DOCK_CLOSE_DX;
}

export function isHorizontallyScrollableSize(scrollWidth: number, clientWidth: number) {
  return scrollWidth > clientWidth + DOCK_SCROLL_SLACK;
}

export function isDockBlockedTag(tagName: string, role: string | null) {
  const tag = tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return role === "slider";
}

/** Horizontal movement large enough that a trailing click should not follow a link. */
export function isClearHorizontalSwipe(dx: number, dy: number, minDx = SWIPE_CLICK_DX, ratio = SWIPE_CLICK_RATIO) {
  return Math.abs(dx) >= minDx && Math.abs(dx) > Math.abs(dy) * ratio;
}

export function isTapGesture(dx: number, dy: number, slop = TAP_SLOP_PX) {
  return Math.abs(dx) < slop && Math.abs(dy) < slop;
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

export function shouldSuppressClickAfterSwipe(input: {
  dockSwipe: boolean;
  phone: boolean;
  blockedControl: boolean;
  dx: number;
  dy: number;
}) {
  if (input.dockSwipe) return true;
  if (!input.phone || input.blockedControl) return false;
  return isClearHorizontalSwipe(input.dx, input.dy);
}

let swipeClickSuppressUntil = 0;

export function armSwipeClickSuppression(now = Date.now(), windowMs = SWIPE_CLICK_SUPPRESS_MS) {
  swipeClickSuppressUntil = now + windowMs;
}

/** Swallow at most one click while the suppression window is open. */
export function consumeSwipeClickSuppression(now = Date.now()) {
  if (swipeClickSuppressUntil === 0) return false;
  if (now > swipeClickSuppressUntil) {
    swipeClickSuppressUntil = 0;
    return false;
  }
  swipeClickSuppressUntil = 0;
  return true;
}

export function resetSwipeClickSuppression() {
  swipeClickSuppressUntil = 0;
}
