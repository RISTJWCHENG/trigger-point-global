export const DOCK_EDGE_PX = 88;
export const DOCK_OPEN_DX = 36;
export const DOCK_CLOSE_DX = 30;
export const DOCK_HORIZONTAL_RATIO = 1.4;
export const DOCK_SCROLL_SLACK = 2;

/** Right-thumb zone, measured from the right edge of the viewport. */
export function inDockEdgeZone(clientX: number, innerWidth: number, edgePx = DOCK_EDGE_PX) {
  return clientX >= innerWidth - edgePx;
}

/** Left swipe that should open the dock. `dx` is currentX − startX. */
export function isDockOpenSwipe(dx: number, dy: number) {
  return dx <= -DOCK_OPEN_DX && Math.abs(dx) > Math.abs(dy) * DOCK_HORIZONTAL_RATIO;
}

/** Right swipe that should close the dock. `dx` is currentX − startX. */
export function isDockCloseSwipe(dx: number, dy: number) {
  return dx >= DOCK_CLOSE_DX && Math.abs(dx) > Math.abs(dy) * DOCK_HORIZONTAL_RATIO;
}

export function isHorizontallyScrollableSize(scrollWidth: number, clientWidth: number) {
  return scrollWidth > clientWidth + DOCK_SCROLL_SLACK;
}

export function isDockBlockedTag(tagName: string, role: string | null) {
  const tag = tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return role === "slider";
}
