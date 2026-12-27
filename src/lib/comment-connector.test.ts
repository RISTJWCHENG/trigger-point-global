import { describe, expect, it } from "vitest";
import {
  CONNECTOR_CHEVRON,
  CONNECTOR_ELBOW_Y,
  CONNECTOR_GAP,
  CONNECTOR_RADIUS,
  CONNECTOR_SVG_HEIGHT,
  CONNECTOR_SVG_WIDTH,
  CONNECTOR_TIP_X,
  CONNECTOR_TRUNK_X,
  LOCAL_CONNECTOR_PATH,
  replyConnectorPath,
} from "./comment-connector";

describe("replyConnectorPath", () => {
  it("draws a 12px elbow into an open chevron that stops short of the reply avatar", () => {
    expect(LOCAL_CONNECTOR_PATH.elbow).toBe("M 1 0 L 1 8 A 12 12 0 0 0 13 20 L 19 20");
    expect(LOCAL_CONNECTOR_PATH.chevron).toBe("M 14.5 17.6 L 19 20 L 14.5 22.4");
    expect(CONNECTOR_SVG_WIDTH - CONNECTOR_TIP_X).toBe(CONNECTOR_GAP);
    expect(CONNECTOR_TIP_X - (CONNECTOR_TRUNK_X + CONNECTOR_RADIUS)).toBeGreaterThan(CONNECTOR_CHEVRON);
    expect(CONNECTOR_SVG_HEIGHT).toBe(20);
    expect(CONNECTOR_ELBOW_Y).toBe(8);
    expect(CONNECTOR_SVG_HEIGHT - 12).toBe(CONNECTOR_ELBOW_Y);
  });

  it("keeps a later reply on the same trunk down to its own tip", () => {
    const path = replyConnectorPath({ trunkX: 16, startY: 40, elbowY: 128, tipX: 50 });
    expect(path.elbow).toBe("M 16 40 L 16 116 A 12 12 0 0 0 28 128 L 50 128");
    expect(path.chevron).toBe("M 45.5 125.6 L 50 128 L 45.5 130.4");
  });
});
