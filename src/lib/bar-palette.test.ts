import { describe, expect, it } from "vitest";
import { barSlots } from "./bar-palette";

describe("bar palette", () => {
  it("keeps the same three colours for a slug", () => {
    expect(barSlots("will-nato-have-more-than-32-member-states")).toEqual(barSlots("will-nato-have-more-than-32-member-states"));
  });

  it("picks three different slots from the six-colour palette", () => {
    const slots = barSlots("which-company-will-have-the-largest-market-capitalization");
    expect(new Set(slots).size).toBe(3);
    for (const slot of slots) expect(slot).toBeGreaterThanOrEqual(1);
    expect(slots.every((slot) => slot <= 6)).toBe(true);
  });

  it("gives neighbouring markets different combinations", () => {
    const nvidia = barSlots("which-company-will-have-the-largest-market-capitalization-at-the").join(",");
    const models = barSlots("which-ai-models-will-be-released-in-december-2027").join(",");
    expect(nvidia).not.toBe(models);
  });
});
