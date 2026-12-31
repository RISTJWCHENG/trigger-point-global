import { describe, expect, it } from "vitest";
import {
  CONNECTOR_ARROW_GAP,
  CONNECTOR_CHEVRON,
  CONNECTOR_GAP,
  CONNECTOR_RADIUS,
  CONNECTOR_SVG_WIDTH,
  CONNECTOR_TIP_X,
  replyHoverPath,
  threadRestPaths,
  topArrowPath,
} from "./comment-connector";

describe("threadRestPaths", () => {
  it("draws one trunk to the last elbow and branches earlier elbows without a reply arrow", () => {
    const paths = threadRestPaths({
      trunkX: 16,
      startY: 32,
      replies: [
        { elbowY: 80, tipX: 50 },
        { elbowY: 140, tipX: 50 },
      ],
    });
    expect(CONNECTOR_ARROW_GAP).toBe(3);
    expect(paths?.line).toBe(
      "M 16 35 L 16 128 A 12 12 0 0 0 28 140 L 50 140 M 16 68 A 12 12 0 0 0 28 80 L 50 80",
    );
    expect(paths?.arrow).toBe("M 13.6 39.5 L 16 35 L 18.4 39.5");
    expect(paths?.line.includes("L 16 68")).toBe(false);
    expect(threadRestPaths({ trunkX: 16, startY: 32, replies: [] })).toBeNull();
  });

  it("ends a single reply on a plain line at the avatar gap", () => {
    const paths = threadRestPaths({
      trunkX: 16,
      startY: 32,
      replies: [{ elbowY: 80, tipX: 50 }],
    });
    expect(paths?.line).toBe("M 16 35 L 16 68 A 12 12 0 0 0 28 80 L 50 80");
    expect(CONNECTOR_SVG_WIDTH - CONNECTOR_TIP_X).toBe(CONNECTOR_GAP);
    expect(CONNECTOR_TIP_X - (1 + CONNECTOR_RADIUS)).toBeGreaterThan(CONNECTOR_CHEVRON);
  });
});

describe("replyHoverPath", () => {
  it("runs from the reply avatar up the trunk into the top arrow tip", () => {
    const path = replyHoverPath({ trunkX: 16, startY: 32, elbowY: 128, tipX: 50 });
    expect(path.line).toBe("M 50 128 L 28 128 A 12 12 0 0 1 16 116 L 16 35");
    expect(path.arrow).toBe(topArrowPath(16, 35));
    expect(path.arrow).toBe("M 13.6 39.5 L 16 35 L 18.4 39.5");
  });
});
