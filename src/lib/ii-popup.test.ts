import { describe, expect, it } from "vitest";
import { II_POPUP_BLOCKED, watchWindowOpen } from "./ii-popup";

describe("watchWindowOpen", () => {
  it("reports a blocked popup when window.open returns null", () => {
    const watch = watchWindowOpen((() => null) as typeof window.open);
    expect(watch.open("https://identity.ic0.app", "idpWindow")).toBeNull();
    expect(watch.blocked()).toBe(true);
    expect(watch.opened()).toBe(false);
    expect(II_POPUP_BLOCKED).toMatch(/Allow pop-ups/);
  });

  it("reports an opened popup when window.open returns a window", () => {
    const fake = { closed: false } as Window;
    const watch = watchWindowOpen((() => fake) as typeof window.open);
    expect(watch.open("https://identity.ic0.app", "idpWindow")).toBe(fake);
    expect(watch.blocked()).toBe(false);
    expect(watch.opened()).toBe(true);
  });
});
