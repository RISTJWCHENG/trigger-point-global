"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ThemeSwitch } from "./theme-switch";
import { NavigationSwitch } from "./mobile-nav";
import { useI18n } from "./lang";
import { cn } from "@/lib/format";

export type MoreUser = { name: string; username: string; theme?: string } | null;

const itemClass = "flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-sm text-secondary hover:bg-pill hover:text-ink";

const MOBILE_NAV_ITEMS = [
  { href: "/?fy=0", key: "home" as const, match: "/", test: "home", icon: HomeNavIcon },
  { href: "/topics", key: "topics" as const, match: "/topics", test: "topics", icon: TopicsNavIcon },
  { href: "/create", key: "createShort" as const, match: "/create", test: "create", icon: CreateNavIcon },
  { href: "/leaderboard", key: "board" as const, match: "/leaderboard", test: "board", icon: BoardNavIcon },
  { href: "/portfolio", key: "portfolio" as const, match: "/portfolio", test: "portfolio", icon: PortfolioNavIcon },
];

function mobileNavActive(pathname: string, match: string) {
  if (match === "/") return pathname === "/";
  return pathname === match || pathname.startsWith(`${match}/`);
}

export const MoreMenuPanel = forwardRef<
  HTMLDivElement,
  {
    user: MoreUser;
    menuId: string;
    onSignOut: () => void;
    onNavigate: () => void;
    onEscape: () => void;
    style?: CSSProperties;
    variant?: "row" | "icon";
  }
>(function MoreMenuPanel({ user, menuId, onSignOut, onNavigate, onEscape, style, variant = "row" }, ref) {
  const { t } = useI18n();
  const pathname = usePathname();
  const mobile = variant === "icon";
  return (
    <div
      ref={ref}
      id={menuId}
      role="dialog"
      aria-label={t("more")}
      data-testid="more-menu"
      className="z-[70] max-h-[calc(100dvh-16px)] overflow-y-auto rounded-xl border border-line bg-card p-2 shadow-sheet"
      style={style}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onEscape();
          return;
        }
        if (event.key !== "Tab") event.stopPropagation();
      }}
    >
      {user ? (
        <div className="flex flex-col">
          <Link href={`/profile/${user.username}`} className="block rounded-lg px-2.5 py-1.5 hover:bg-pill" data-menu-focus onClick={onNavigate}>
            <span className="block truncate text-sm font-medium text-ink">{user.name}</span>
            <span className="block truncate text-xs text-secondary">@{user.username}</span>
          </Link>
          <Link href="/settings" className={itemClass} onClick={onNavigate}>
            {t("settings")}
          </Link>
          <button type="button" className={itemClass} onClick={onSignOut}>
            {t("signOut")}
          </button>
        </div>
      ) : (
        <div className="flex flex-col">
          <Link href="/signin" className={itemClass} data-menu-focus onClick={onNavigate}>
            {t("signIn")}
          </Link>
          <Link href="/signup" className={itemClass} onClick={onNavigate}>
            {t("account")}
          </Link>
        </div>
      )}
      {mobile && (
        <nav className="mt-2 border-t border-line pt-2" aria-label={t("openNavigation")} data-testid="more-menu-nav">
          {MOBILE_NAV_ITEMS.map((item) => {
            const on = mobileNavActive(pathname, item.match);
            return (
              <Link
                key={item.test}
                href={item.href}
                data-testid={`more-nav-${item.test}`}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm",
                  on ? "bg-pill font-medium text-ink" : "text-secondary hover:bg-pill hover:text-ink",
                )}
                onClick={onNavigate}
              >
                <item.icon />
                {t(item.key)}
              </Link>
            );
          })}
        </nav>
      )}
      <div className="mt-2 border-t border-line pt-2">
        <ThemeSwitch accountTheme={user?.theme} signedIn={!!user} />
      </div>
      <NavigationSwitch className="mt-2 border-t border-line pt-2" />
      <div className="mt-2 border-t border-line pt-2">
        <Link href="/developers" className="block rounded-lg px-2.5 py-1 text-[11px] text-muted hover:text-ink" onClick={onNavigate}>
          {t("apiReference")}
        </Link>
        <p className="px-2.5 pb-1 pt-1 text-[11px] leading-relaxed text-secondary">{t("play")}</p>
      </div>
    </div>
  );
});

function DotsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <circle cx="6" cy="12" r="1.35" />
      <circle cx="12" cy="12" r="1.35" />
      <circle cx="18" cy="12" r="1.35" />
    </svg>
  );
}

export function MoreMenu({
  user,
  onSignOut,
  variant,
}: {
  user: MoreUser;
  onSignOut: () => void;
  variant: "row" | "icon";
}) {
  const { t } = useI18n();
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);

  const measure = useCallback(() => {
    const button = buttonRef.current;
    const panel = panelRef.current;
    if (!button || !panel) return null;
    const rect = button.getBoundingClientRect();
    const width = Math.min(variant === "icon" ? 232 : Math.max(rect.width, 220), window.innerWidth - 16);
    let left = variant === "icon" ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    panel.style.width = `${width}px`;
    const height = panel.offsetHeight;
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
    return { top, left, width };
  }, [variant]);

  function close(restoreFocus: boolean) {
    setOpen(false);
    setBox(null);
    if (restoreFocus) buttonRef.current?.focus();
  }

  useLayoutEffect(() => {
    if (!open) {
      focused.current = false;
      return;
    }
    const next = measure();
    if (!next) return;
    setBox((current) => (current && current.top === next.top && current.left === next.left && current.width === next.width ? current : next));
  }, [open, measure, user]);

  useEffect(() => {
    if (!open || !box || focused.current) return;
    focused.current = true;
    panelRef.current?.querySelector<HTMLElement>("[data-menu-focus]")?.focus();
  }, [open, box]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      setBox(null);
      buttonRef.current?.focus();
    }
    function onPointer(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && rootRef.current?.contains(target)) return;
      setOpen(false);
      setBox(null);
    }
    function onMove() {
      const next = measure();
      if (!next) return;
      setBox((current) => (current && current.top === next.top && current.left === next.left && current.width === next.width ? current : next));
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, measure]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={menuId}
        aria-label={t("more")}
        data-testid="nav-more"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          variant === "icon"
            ? "inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary hover:bg-pill hover:text-ink"
            : "mt-2 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-secondary hover:bg-pill hover:text-ink",
          open && "bg-pill text-ink",
        )}
      >
        <DotsIcon />
        {variant === "row" && <span className="flex-1">{t("more")}</span>}
      </button>
      {open && (
        <MoreMenuPanel
          ref={panelRef}
          user={user}
          menuId={menuId}
          variant={variant}
          onNavigate={() => close(false)}
          onEscape={() => close(true)}
          onSignOut={() => {
            close(false);
            void onSignOut();
          }}
          style={{
            position: "fixed",
            visibility: box ? "visible" : "hidden",
            top: box?.top ?? 0,
            left: box?.left ?? 0,
            width: box?.width ?? 232,
          }}
        />
      )}
    </div>
  );
}

function NavIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      {children}
    </svg>
  );
}

function HomeNavIcon() {
  return (
    <NavIcon>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z" />
    </NavIcon>
  );
}

function TopicsNavIcon() {
  return (
    <NavIcon>
      <path d="M5 6h14M5 12h14M5 18h9" strokeLinecap="round" />
    </NavIcon>
  );
}

function CreateNavIcon() {
  return (
    <NavIcon>
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </NavIcon>
  );
}

function BoardNavIcon() {
  return (
    <NavIcon>
      <path d="M5 19V10M12 19V5M19 19v-7" strokeLinecap="round" />
    </NavIcon>
  );
}

function PortfolioNavIcon() {
  return (
    <NavIcon>
      <rect x="4" y="6" width="16" height="13" rx="2" />
      <path d="M8 6V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1" />
    </NavIcon>
  );
}
