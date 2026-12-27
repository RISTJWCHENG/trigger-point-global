export const MOBILE_NAV_KEY = "tpg.mobileNavPosition";
export const MOBILE_NAV_EVENT = "tpg-mobile-nav";

export type MobileNavPosition = "right" | "left" | "bottom";

export function parseMobileNavPosition(value: string | null | undefined): MobileNavPosition {
  if (value === "left" || value === "bottom" || value === "right") return value;
  return "right";
}

export function readMobileNavPosition(): MobileNavPosition {
  try {
    return parseMobileNavPosition(localStorage.getItem(MOBILE_NAV_KEY));
  } catch {
    return "right";
  }
}

export function applyMobileNavPosition(value: MobileNavPosition) {
  const next = parseMobileNavPosition(value);
  document.documentElement.dataset.mobileNav = next;
  try {
    localStorage.setItem(MOBILE_NAV_KEY, next);
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new Event(MOBILE_NAV_EVENT));
  return next;
}
