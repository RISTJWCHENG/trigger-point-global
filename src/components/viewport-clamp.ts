"use client";

import { useLayoutEffect, useRef } from "react";
import { horizontalShift } from "@/lib/viewport-clamp";

/** Nudge an open popover so it stays inside the viewport on a narrow phone. */
export function useViewportClamp<T extends HTMLElement>(active: boolean) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const apply = () => {
      el.style.transform = "";
      const rect = el.getBoundingClientRect();
      const dx = horizontalShift(rect.left, rect.width, window.innerWidth);
      el.style.transform = dx ? `translateX(${dx}px)` : "";
    };
    apply();
    window.addEventListener("resize", apply);
    return () => {
      window.removeEventListener("resize", apply);
      el.style.transform = "";
    };
  }, [active]);
  return ref;
}
