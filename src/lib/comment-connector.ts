/** Geometry for the market comment reply connector. */

export const CONNECTOR_STROKE = 1.75;
export const CONNECTOR_RADIUS = 12;
export const CONNECTOR_GAP = 3;
export const CONNECTOR_TIP_X = 19;
export const CONNECTOR_SVG_WIDTH = 22;
export const CONNECTOR_SVG_HEIGHT = 24;
export const CONNECTOR_ELBOW_Y = 12;
export const CONNECTOR_TRUNK_X = 1;
export const CONNECTOR_CHEVRON = 4.5;
export const CONNECTOR_CHEVRON_WING = 2.4;

export type ConnectorPath = {
  elbow: string;
  chevron: string;
};

export function replyConnectorPath(opts: {
  trunkX: number;
  startY: number;
  elbowY: number;
  tipX: number;
}): ConnectorPath {
  const radius = CONNECTOR_RADIUS;
  const curveStartY = opts.elbowY - radius;
  const elbow = [
    `M ${round(opts.trunkX)} ${round(opts.startY)}`,
    `L ${round(opts.trunkX)} ${round(curveStartY)}`,
    `A ${radius} ${radius} 0 0 0 ${round(opts.trunkX + radius)} ${round(opts.elbowY)}`,
    `L ${round(opts.tipX)} ${round(opts.elbowY)}`,
  ].join(" ");
  const wingX = opts.tipX - CONNECTOR_CHEVRON;
  const chevron = [
    `M ${round(wingX)} ${round(opts.elbowY - CONNECTOR_CHEVRON_WING)}`,
    `L ${round(opts.tipX)} ${round(opts.elbowY)}`,
    `L ${round(wingX)} ${round(opts.elbowY + CONNECTOR_CHEVRON_WING)}`,
  ].join(" ");
  return { elbow, chevron };
}

export const LOCAL_CONNECTOR_PATH = replyConnectorPath({
  trunkX: CONNECTOR_TRUNK_X,
  startY: 0,
  elbowY: CONNECTOR_SVG_HEIGHT,
  tipX: CONNECTOR_TIP_X,
});

function round(value: number) {
  return Math.round(value * 100) / 100;
}
