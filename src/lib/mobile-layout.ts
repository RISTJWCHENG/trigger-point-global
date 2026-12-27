export const MOBILE_LAYOUT_KEY = "tpg.mobileLayoutMode";
export const MOBILE_LAYOUT_EVENT = "tpg-mobile-layout";

export type MobileLayoutMode = "classic" | "minimal";

export function parseMobileLayoutMode(value: string | null | undefined): MobileLayoutMode {
  return value === "minimal" ? "minimal" : "classic";
}

export function readMobileLayoutMode(): MobileLayoutMode {
  try {
    return parseMobileLayoutMode(localStorage.getItem(MOBILE_LAYOUT_KEY));
  } catch {
    return "classic";
  }
}

export function applyMobileLayoutMode(value: MobileLayoutMode) {
  const next = parseMobileLayoutMode(value);
  document.documentElement.dataset.mobileLayout = next;
  try {
    localStorage.setItem(MOBILE_LAYOUT_KEY, next);
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new Event(MOBILE_LAYOUT_EVENT));
  return next;
}

export function mobileLayoutHint(side: "right" | "left") {
  return side === "left" ? "Swipe from left edge for menu" : "Swipe from right edge for menu";
}
