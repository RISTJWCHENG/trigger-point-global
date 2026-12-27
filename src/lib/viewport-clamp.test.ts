import { describe, expect, it } from "vitest";
import { horizontalShift } from "./viewport-clamp";

describe("horizontalShift", () => {
  it("leaves a box that already sits inside the viewport", () => {
    expect(horizontalShift(1100, 288, 1440)).toBe(0);
  });

  it("pushes a right-anchored popover back on screen when the trigger sits on the left", () => {
    // 288px share menu, right edge aligned with a 44px icon at x=16 → left = -228
    expect(horizontalShift(-228, 288, 360)).toBe(240);
    expect(-228 + 240).toBe(12);
  });

  it("pulls a left-anchored popover back when it would overflow the right edge", () => {
    expect(horizontalShift(200, 288, 390)).toBe(390 - 12 - 488);
  });
});
