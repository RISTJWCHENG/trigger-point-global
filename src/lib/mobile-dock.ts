export const DOCK_EDGE_PX = 88;
export const DOCK_OPEN_DX = 36;
export const DOCK_CLOSE_DX = 30;
export const DOCK_HORIZONTAL_RATIO = 1.4;
export const DOCK_SCROLL_SLACK = 2;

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
