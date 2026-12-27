"use client";

import { createContext, useContext, useEffect, useState } from "react";
import {
  applyMobileNavPosition,
  MOBILE_NAV_EVENT,
  parseMobileNavPosition,
  readMobileNavPosition,
  type MobileNavPosition,
} from "@/lib/mobile-nav";
import { cn } from "@/lib/format";

const OPTIONS = [
  { id: "right", label: "Right" },
  { id: "left", label: "Left" },
  { id: "bottom", label: "Bottom" },
] as const;

const MobileNavContext = createContext<{
  position: MobileNavPosition;
  setPosition: (value: MobileNavPosition) => void;
}>({
  position: "right",
  setPosition: () => undefined,
});

export function MobileNavProvider({ children }: { children: React.ReactNode }) {
  const [position, setPositionState] = useState<MobileNavPosition>("right");

  useEffect(() => {
    const sync = () => setPositionState(readMobileNavPosition());
    sync();
    window.addEventListener(MOBILE_NAV_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(MOBILE_NAV_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  function setPosition(value: MobileNavPosition) {
    setPositionState(applyMobileNavPosition(value));
  }

  return <MobileNavContext.Provider value={{ position, setPosition }}>{children}</MobileNavContext.Provider>;
}

export function useMobileNav() {
  return useContext(MobileNavContext);
}

export function NavigationSwitch({ className }: { className?: string }) {
  const { position, setPosition } = useMobileNav();

  return (
    <div className={cn("lg:hidden", className)} data-testid="mobile-nav-setting">
      <p className="mb-1.5 px-0.5 text-[11px] font-medium text-muted">Navigation</p>
      <div
        role="radiogroup"
        aria-label="Navigation"
        data-testid="mobile-nav-switcher"
        className="theme-seg"
        onKeyDown={(event) => {
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const index = Math.max(0, OPTIONS.findIndex((item) => item.id === position));
          const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
          const next = OPTIONS[(index + delta + OPTIONS.length) % OPTIONS.length];
          setPosition(next.id);
          event.currentTarget.querySelector<HTMLElement>(`[data-testid="mobile-nav-pos-${next.id}"]`)?.focus();
        }}
      >
        {OPTIONS.map((item) => {
          const on = position === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={on}
              data-testid={`mobile-nav-pos-${item.id}`}
              onClick={() => setPosition(parseMobileNavPosition(item.id))}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
