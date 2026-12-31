import { describe, expect, it } from "vitest";
import { flowDrawAction } from "./comment-flow";

describe("flowDrawAction", () => {
  it("starts the first hover once that reply path is ready", () => {
    expect(flowDrawAction({ hotKey: "a", pathKey: null, animatedKey: null, hasPath: false })).toBe("wait");
    expect(flowDrawAction({ hotKey: "a", pathKey: "a", animatedKey: null, hasPath: true })).toBe("start");
  });

  it("waits for the new reply path on a direct switch, then starts that path", () => {
    expect(flowDrawAction({ hotKey: "b", pathKey: "a", animatedKey: "a", hasPath: true })).toBe("wait");
    expect(flowDrawAction({ hotKey: "b", pathKey: "b", animatedKey: "a", hasPath: true })).toBe("start");
  });

  it("does not treat a switch as already animated before the new path arrives", () => {
    // The live bug marked the new key animated while the old path was still current,
    // then skipped the draw when the new path arrived.
    expect(flowDrawAction({ hotKey: "b", pathKey: "a", animatedKey: "b", hasPath: true })).toBe("wait");
    expect(flowDrawAction({ hotKey: "b", pathKey: "b", animatedKey: "b", hasPath: true })).toBe("keep");
  });

  it("keeps a remeasure of the same reply and clears when the pointer leaves", () => {
    expect(flowDrawAction({ hotKey: "b", pathKey: "b", animatedKey: "b", hasPath: true })).toBe("keep");
    expect(flowDrawAction({ hotKey: null, pathKey: "b", animatedKey: "b", hasPath: true })).toBe("clear");
  });
});
