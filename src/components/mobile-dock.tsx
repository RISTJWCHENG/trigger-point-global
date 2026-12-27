"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "./lang";
import { useMobileNav } from "./mobile-nav";
import { cn } from "@/lib/format";
import {
  inDockEdgeZone,
  isDockBlockedTag,
  isDockCloseSwipe,
  isDockOpenSwipe,
  isHorizontallyScrollableSize,
  type DockSide,
} from "@/lib/mobile-dock";

const ITEMS = [
  { href: "/?fy=0", key: "home" as const, match: "/", icon: HomeIcon, test: "home" },
  { href: "/topics", key: "topics" as const, match: "/topics", icon: TopicsIcon, test: "topics" },
  { href: "/create", key: "createShort" as const, match: "/create", icon: PlusIcon, test: "create" },
  { href: "/leaderboard", key: "board" as const, match: "/leaderboard", icon: BoardIcon, test: "board" },
  { href: "/portfolio", key: "portfolio" as const, match: "/portfolio", icon: PortfolioIcon, test: "portfolio" },
];

function overlayOpen() {
  return Boolean(
    document.querySelector(
      '[aria-modal="true"], [data-testid="trade-sheet"], [data-testid="more-menu"], [data-testid="command-palette"], [data-testid="welcome"], [data-testid="filters-panel"], [data-testid="shortcuts"]',
    ),
  );
}

function gestureBlocked(target: EventTarget | null) {
  if (overlayOpen()) return true;
  let node = target instanceof Element ? target : null;
  while (node) {
    if (isDockBlockedTag(node.tagName, node.getAttribute("role"))) return true;
    if (node instanceof SVGElement && node.closest("svg.touch-none, [data-chart]")) return true;
    if (node instanceof HTMLElement && isHorizontallyScrollableSize(node.scrollWidth, node.clientWidth)) {
      const overflowX = getComputedStyle(node).overflowX;
      if (overflowX === "auto" || overflowX === "scroll" || overflowX === "overlay") return true;
    }
    node = node.parentElement;
  }
  return false;
}

function isPhone() {
  return window.matchMedia("(max-width: 1023px)").matches;
}

function activePath(pathname: string, match: string) {
  if (match === "/") return pathname === "/";
  return pathname === match || pathname.startsWith(`${match}/`);
}

export function MobileNavChrome() {
  const { position } = useMobileNav();
  if (position === "bottom") return <MobileBottomBar />;
  return <MobileDock side={position} />;
}

function MobileBottomBar() {
  const pathname = usePathname();
  const { t } = useI18n();
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 grid h-[calc(4rem+env(safe-area-inset-bottom))] grid-cols-5 border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] lg:hidden"
      data-testid="mobile-bottom-bar"
    >
      {ITEMS.map((item) => (
        <Link
          key={item.test}
          href={item.href}
          data-testid={`mobile-nav-${item.test}`}
          className={cn(
            "flex flex-col items-center justify-center gap-1 text-[10px]",
            activePath(pathname, item.match) ? "text-ink" : "text-muted",
          )}
        >
          <item.icon />
          {t(item.key)}
        </Link>
      ))}
    </nav>
  );
}

function MobileDock({ side }: { side: DockSide }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);
  const sideRef = useRef(side);
  const handleRef = useRef<HTMLButtonElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  openRef.current = open;
  sideRef.current = side;

  useEffect(() => {
    setOpen(false);
  }, [pathname, side]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let startX = 0;
    let startY = 0;
    let tracking = false;
    let fromHandle = false;
    let closing = false;

    function onStart(event: TouchEvent) {
      if (!isPhone() || event.touches.length !== 1) {
        tracking = false;
        return;
      }
      const touch = event.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      fromHandle = Boolean(handleRef.current?.contains(event.target as Node));
      closing = openRef.current && Boolean(dockRef.current?.contains(event.target as Node));
      if (openRef.current) {
        tracking = closing;
        return;
      }
      if (gestureBlocked(event.target) && !fromHandle) {
        tracking = false;
        return;
      }
      tracking = fromHandle || inDockEdgeZone(touch.clientX, window.innerWidth, sideRef.current);
    }

    function onMove(event: TouchEvent) {
      if (!tracking || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (!openRef.current && isDockOpenSwipe(dx, dy, sideRef.current)) {
        event.preventDefault();
        tracking = false;
        setOpen(true);
        return;
      }
      if (openRef.current && closing && isDockCloseSwipe(dx, dy, sideRef.current)) {
        event.preventDefault();
        tracking = false;
        setOpen(false);
      }
    }

    function onEnd() {
      tracking = false;
      closing = false;
    }

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  return (
    <div className="lg:hidden" data-testid="mobile-dock-root" data-side={side}>
      {open && (
        <button
          type="button"
          className="mobile-dock-backdrop"
          aria-label={t("closeNavigation")}
          data-testid="mobile-dock-backdrop"
          onClick={() => setOpen(false)}
        />
      )}

      <button
        ref={handleRef}
        type="button"
        className={cn("mobile-dock-handle", side === "left" && "is-left", open && "is-open")}
        aria-label={t("openNavigation")}
        aria-expanded={open}
        aria-controls="mobile-nav-dock"
        data-testid="mobile-dock-handle"
        onClick={() => setOpen(true)}
      >
        <span className="mobile-dock-pill" aria-hidden="true" />
      </button>

      <nav
        ref={dockRef}
        id="mobile-nav-dock"
        className={cn("mobile-dock", side === "left" && "is-left", open && "is-open")}
        aria-label={t("openNavigation")}
        aria-hidden={!open}
        data-testid="mobile-dock"
      >
        {ITEMS.map((item) => {
          const on = activePath(pathname, item.match);
          return (
            <Link
              key={item.test}
              href={item.href}
              data-testid={`mobile-nav-${item.test}`}
              tabIndex={open ? 0 : -1}
              className={cn("mobile-dock-item", on && "is-active", item.test === "create" && "is-create")}
              onClick={() => setOpen(false)}
            >
              <item.icon />
              <span>{t(item.key)}</span>
              {on && <span className="mobile-dock-indicator" aria-hidden="true" />}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      {children}
    </svg>
  );
}

function HomeIcon() {
  return (
    <Icon>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z" />
    </Icon>
  );
}
function TopicsIcon() {
  return (
    <Icon>
      <path d="M5 6h14M5 12h14M5 18h9" strokeLinecap="round" />
    </Icon>
  );
}
function PortfolioIcon() {
  return (
    <Icon>
      <rect x="4" y="6" width="16" height="13" rx="2" />
      <path d="M8 6V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1" />
    </Icon>
  );
}
function BoardIcon() {
  return (
    <Icon>
      <path d="M5 19V10M12 19V5M19 19v-7" strokeLinecap="round" />
    </Icon>
  );
}
function PlusIcon() {
  return (
    <Icon>
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </Icon>
  );
}
