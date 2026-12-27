export const VIEWPORT_PAD = 12;

/** Horizontal shift that keeps a box inside the viewport with `pad` gutters. */
export function horizontalShift(left: number, width: number, viewport: number, pad = VIEWPORT_PAD) {
  const right = left + width;
  let dx = 0;
  if (left < pad) dx = pad - left;
  if (right + dx > viewport - pad) dx += viewport - pad - (right + dx);
  if (left + dx < pad) dx = pad - left;
  return dx;
}
