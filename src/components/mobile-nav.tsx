"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { ThemeSwitch } from "./theme-switch";
import {
  applyMobileLayoutMode,
  MOBILE_LAYOUT_EVENT,
  parseMobileLayoutMode,
  readMobileLayoutMode,
  type MobileLayoutMode,
} from "@/lib/mobile-layout";
import {
  applyMobileNavPosition,
  MOBILE_NAV_EVENT,
  parseMobileNavPosition,
  readMobileNavPosition,
  type MobileNavPosition,
} from "@/lib/mobile-nav";
import { cn } from "@/lib/format";

const EDGE_OPTIONS = [
  { id: "right", label: "Right" },
  { id: "left", label: "Left" },
] as const;

const MODE_OPTIONS = [
  { id: "classic", label: "Classic" },
  { id: "minimal", label: "Minimal" },
] as const;

const MobileNavContext = createContext<{
  position: MobileNavPosition;
  setPosition: (value: MobileNavPosition) => void;
  mode: MobileLayoutMode;
  setMode: (value: MobileLayoutMode) => void;
}>({
  position: "right",
  setPosition: () => undefined,
  mode: "classic",
  setMode: () => undefined,
});

export function MobileNavProvider({ children }: { children: React.ReactNode }) {
  const [position, setPositionState] = useState<MobileNavPosition>("right");
  const [mode, setModeState] = useState<MobileLayoutMode>("classic");

  useEffect(() => {
    const syncNav = () => setPositionState(readMobileNavPosition());
    const syncMode = () => setModeState(readMobileLayoutMode());
    syncNav();
    syncMode();
    window.addEventListener(MOBILE_NAV_EVENT, syncNav);
    window.addEventListener(MOBILE_LAYOUT_EVENT, syncMode);
    window.addEventListener("storage", syncNav);
    window.addEventListener("storage", syncMode);
    return () => {
      window.removeEventListener(MOBILE_NAV_EVENT, syncNav);
      window.removeEventListener(MOBILE_LAYOUT_EVENT, syncMode);
      window.removeEventListener("storage", syncNav);
      window.removeEventListener("storage", syncMode);
    };
  }, []);

  function setPosition(value: MobileNavPosition) {
    setPositionState(applyMobileNavPosition(value));
  }

  function setMode(value: MobileLayoutMode) {
    setModeState(applyMobileLayoutMode(value));
  }

  return <MobileNavContext.Provider value={{ position, setPosition, mode, setMode }}>{children}</MobileNavContext.Provider>;
}

export function useMobileNav() {
  return useContext(MobileNavContext);
}

function SegmentedSwitch<T extends string>({
  label,
  testId,
  options,
  value,
  onChange,
}: {
  label: string;
  testId: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-testid={testId}
      className="theme-seg cols-2"
      onKeyDown={(event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const index = Math.max(0, options.findIndex((item) => item.id === value));
        const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
        const next = options[(index + delta + options.length) % options.length];
        onChange(next.id);
        event.currentTarget.querySelector<HTMLElement>(`[data-testid="${testId}-${next.id}"]`)?.focus();
      }}
    >
      {options.map((item) => {
        const on = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-testid={`${testId}-${item.id}`}
            onClick={() => onChange(item.id)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function NavigationSwitch({ className }: { className?: string }) {
  const { position, setPosition, mode, setMode } = useMobileNav();

  return (
    <div className={cn("lg:hidden", className)} data-testid="mobile-nav-setting">
      <p className="mb-1.5 px-0.5 text-[11px] font-medium text-muted">Navigation</p>
      <p className="mb-1 px-0.5 text-[11px] text-muted">Mode</p>
      <SegmentedSwitch
        label="Mode"
        testId="mobile-layout-mode"
        options={MODE_OPTIONS}
        value={mode}
        onChange={(value) => setMode(parseMobileLayoutMode(value))}
      />
      <p className="mb-1 mt-2 px-0.5 text-[11px] text-muted">Edge</p>
      <SegmentedSwitch
        label="Edge"
        testId="mobile-nav-pos"
        options={EDGE_OPTIONS}
        value={position}
        onChange={(value) => setPosition(parseMobileNavPosition(value))}
      />
    </div>
  );
}

export function DrawerSettings({
  accountTheme,
  signedIn,
}: {
  accountTheme?: string;
  signedIn: boolean;
}) {
  const { position, setPosition, mode, setMode } = useMobileNav();
  return (
    <div className="mt-auto border-t border-line pt-2" data-testid="mobile-drawer-settings">
      <ThemeSwitchStacked accountTheme={accountTheme} signedIn={signedIn} />
      <p className="mb-1 mt-2 px-0.5 text-[10px] font-medium text-muted">Mode</p>
      <SegmentedSwitch
        label="Mode"
        testId="drawer-layout-mode"
        options={MODE_OPTIONS}
        value={mode}
        onChange={(value) => setMode(parseMobileLayoutMode(value))}
      />
      <p className="mb-1 mt-2 px-0.5 text-[10px] font-medium text-muted">Edge</p>
      <SegmentedSwitch
        label="Edge"
        testId="drawer-nav-pos"
        options={EDGE_OPTIONS}
        value={position}
        onChange={(value) => setPosition(parseMobileNavPosition(value))}
      />
    </div>
  );
}

function ThemeSwitchStacked({ accountTheme, signedIn }: { accountTheme?: string; signedIn: boolean }) {
  return <ThemeSwitch accountTheme={accountTheme} signedIn={signedIn} className="stacked" />;
}
