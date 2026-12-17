"use client";

import { useEffect, useState } from "react";
import { saveAccountPref } from "@/lib/client";
import { cn } from "@/lib/format";

const THEMES = [
  { id: "atelier", label: "Atelier" },
  { id: "stone", label: "Stone" },
  { id: "charcoal", label: "Charcoal" },
] as const;

type ThemeId = (typeof THEMES)[number]["id"];

function applyTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id;
  localStorage.setItem("tpg-theme", id);
}

export function ThemeSwitch({
  accountTheme,
  signedIn = false,
  className,
}: {
  accountTheme?: string;
  signedIn?: boolean;
  className?: string;
}) {
  const [theme, setTheme] = useState<ThemeId>("atelier");
  useEffect(() => {
    const fromAccount = accountTheme === "stone" || accountTheme === "charcoal" || accountTheme === "atelier" ? accountTheme : null;
    const current = fromAccount ?? document.documentElement.dataset.theme;
    if (current === "stone" || current === "charcoal" || current === "atelier") {
      if (fromAccount) applyTheme(fromAccount);
      setTheme(current);
    }
  }, [accountTheme]);

  function choose(id: ThemeId) {
    applyTheme(id);
    setTheme(id);
    if (signedIn) saveAccountPref({ theme: id });
  }

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      data-testid="theme-switcher"
      className={cn("theme-seg", className)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const index = Math.max(0, THEMES.findIndex((item) => item.id === theme));
        const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
        const next = THEMES[(index + delta + THEMES.length) % THEMES.length];
        choose(next.id);
        event.currentTarget.querySelector<HTMLElement>(`[data-testid="theme-${next.id}"]`)?.focus();
      }}
    >
      {THEMES.map((item) => {
        const on = theme === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-testid={`theme-${item.id}`}
            onClick={() => choose(item.id)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
