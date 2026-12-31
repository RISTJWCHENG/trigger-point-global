/** Geometry for the market comment reply connector. */

export const CONNECTOR_STROKE = 1.75;
export const CONNECTOR_RADIUS = 12;
export const CONNECTOR_GAP = 3;
export const CONNECTOR_ARROW_GAP = 3;
export const CONNECTOR_TIP_X = 19;
export const CONNECTOR_SVG_WIDTH = 22;
export const CONNECTOR_SVG_HEIGHT = 20;
export const CONNECTOR_ELBOW_Y = 8;
export const CONNECTOR_TRUNK_X = 1;
export const CONNECTOR_CHEVRON = 4.5;
export const CONNECTOR_CHEVRON_WING = 2.4;

export type RestThreadPaths = {
  line: string;
  arrow: string;
};

export type HoverThreadPath = {
  line: string;
  arrow: string;
};

/** Open chevron pointing up, tip on the trunk below the parent avatar. */
export function topArrowPath(trunkX: number, tipY: number) {
  return [
    `M ${round(trunkX - CONNECTOR_CHEVRON_WING)} ${round(tipY + CONNECTOR_CHEVRON)}`,
    `L ${round(trunkX)} ${round(tipY)}`,
    `L ${round(trunkX + CONNECTOR_CHEVRON_WING)} ${round(tipY + CONNECTOR_CHEVRON)}`,
  ].join(" ");
}

/**
 * Resting thread: one trunk down to the last elbow, then that elbow,
 * plus earlier elbows as arcs that do not redraw the trunk.
 * `startY` is the parent avatar bottom.
 */
export function threadRestPaths(opts: {
  trunkX: number;
  startY: number;
  replies: { elbowY: number; tipX: number }[];
}): RestThreadPaths | null {
  if (opts.replies.length === 0) return null;
  const tipY = opts.startY + CONNECTOR_ARROW_GAP;
  const last = opts.replies[opts.replies.length - 1];
  const lastCurveY = last.elbowY - CONNECTOR_RADIUS;
  const parts = [
    `M ${round(opts.trunkX)} ${round(tipY)}`,
    `L ${round(opts.trunkX)} ${round(lastCurveY)}`,
    `A ${CONNECTOR_RADIUS} ${CONNECTOR_RADIUS} 0 0 0 ${round(opts.trunkX + CONNECTOR_RADIUS)} ${round(last.elbowY)}`,
    `L ${round(last.tipX)} ${round(last.elbowY)}`,
  ];
  for (const reply of opts.replies.slice(0, -1)) {
    const curveY = reply.elbowY - CONNECTOR_RADIUS;
    parts.push(`M ${round(opts.trunkX)} ${round(curveY)}`);
    parts.push(
      `A ${CONNECTOR_RADIUS} ${CONNECTOR_RADIUS} 0 0 0 ${round(opts.trunkX + CONNECTOR_RADIUS)} ${round(reply.elbowY)}`,
    );
    parts.push(`L ${round(reply.tipX)} ${round(reply.elbowY)}`);
  }
  return { line: parts.join(" "), arrow: topArrowPath(opts.trunkX, tipY) };
}

/**
 * Hover stroke runs from the reply avatar, around the elbow, up the trunk,
 * and into the top arrow tip. `startY` is the parent avatar bottom.
 */
export function replyHoverPath(opts: {
  trunkX: number;
  startY: number;
  elbowY: number;
  tipX: number;
}): HoverThreadPath {
  const tipY = opts.startY + CONNECTOR_ARROW_GAP;
  const curveY = opts.elbowY - CONNECTOR_RADIUS;
  return {
    line: [
      `M ${round(opts.tipX)} ${round(opts.elbowY)}`,
      `L ${round(opts.trunkX + CONNECTOR_RADIUS)} ${round(opts.elbowY)}`,
      `A ${CONNECTOR_RADIUS} ${CONNECTOR_RADIUS} 0 0 1 ${round(opts.trunkX)} ${round(curveY)}`,
      `L ${round(opts.trunkX)} ${round(tipY)}`,
    ].join(" "),
    arrow: topArrowPath(opts.trunkX, tipY),
  };
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}
