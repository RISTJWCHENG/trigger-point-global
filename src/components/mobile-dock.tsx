"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "./lang";
import { useMobileNav } from "./mobile-nav";
import { cn } from "@/lib/format";
import {
  armSwipeClickSuppression,
  consumeSwipeClickSuppression,
  resetSwipeClickSuppression,
  inDockEdgeZone,
  isDockBlockedTag,
  isDockCloseSwipe,
  isDockOpenSwipe,
  isEarlyDockCancel,
  isHorizontallyScrollableSize,
  isTapGesture,
  nextGestureMax,
  shouldSuppressClickAfterSwipe,
  swipeClickSuppressionArmed,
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

function isBlockedControl(target: EventTarget | null) {
  let node = target instanceof Element ? target : null;
  while (node) {
    if (isDockBlockedTag(node.tagName, node.getAttribute("role"))) return true;
    node = node.parentElement;
  }
  return false;
}

function cancelIfPossible(event: Event) {
  if (event.cancelable) event.preventDefault();
}

function activePath(pathname: string, match: string) {
  if (match === "/") return pathname === "/";
  return pathname === match || pathname.startsWith(`${match}/`);
}

export function MobileNavChrome() {
  const { position } = useMobileNav();
  return (
    <>
      <MobileSwipeClickGuard />
      {position === "bottom" ? <MobileBottomBar /> : <MobileDock side={position} />}
    </>
  );
}

function MobileSwipeClickGuard() {
  useEffect(() => {
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let maxAbsDx = 0;
    let maxAbsDy = 0;
    let active = false;
    let blocked = false;
    let input: "touch" | "pointer" | null = null;
    let suppressThisGesture = false;

    function begin(clientX: number, clientY: number, target: EventTarget | null, kind: "touch" | "pointer") {
      resetSwipeClickSuppression();
      if (!isPhone()) {
        active = false;
        input = null;
        return;
      }
      startX = lastX = clientX;
      startY = lastY = clientY;
      maxAbsDx = 0;
      maxAbsDy = 0;
      blocked = isBlockedControl(target);
      active = true;
      input = kind;
      suppressThisGesture = false;
    }

    function track(clientX: number, clientY: number) {
      if (!active) return;
      lastX = clientX;
      lastY = clientY;
      maxAbsDx = nextGestureMax(startX, clientX, maxAbsDx);
      maxAbsDy = nextGestureMax(startY, clientY, maxAbsDy);
      if (
        !isTapGesture(maxAbsDx, maxAbsDy) &&
        shouldSuppressClickAfterSwipe({
          dockSwipe: false,
          phone: isPhone(),
          blockedControl: blocked,
          maxAbsDx,
        })
      ) {
        suppressThisGesture = true;
        armSwipeClickSuppression();
      }
    }

    function finish(event: Event, clientX: number, clientY: number) {
      if (!active) return;
      track(clientX, clientY);
      active = false;
      input = null;
      const suppress =
        suppressThisGesture ||
        (!isTapGesture(maxAbsDx, maxAbsDy) &&
          shouldSuppressClickAfterSwipe({
            dockSwipe: false,
            phone: isPhone(),
            blockedControl: blocked,
            maxAbsDx,
            dx: clientX - startX,
            dy: clientY - startY,
          }));
      if (!suppress) return;
      armSwipeClickSuppression();
      cancelIfPossible(event);
    }

    function onTouchStart(event: TouchEvent) {
      if (!isPhone() || event.touches.length !== 1) {
        if (input === "touch" || input === "pointer") {
          active = false;
          input = null;
        }
        resetSwipeClickSuppression();
        return;
      }
      const touch = event.touches[0];
      if (active && input === "pointer") {
        input = "touch";
        track(touch.clientX, touch.clientY);
        return;
      }
      begin(touch.clientX, touch.clientY, event.target, "touch");
    }

    function onTouchMove(event: TouchEvent) {
      if (!active || input !== "touch" || event.touches.length !== 1) return;
      track(event.touches[0].clientX, event.touches[0].clientY);
    }

    function onTouchEnd(event: TouchEvent) {
      if (!active || input !== "touch") return;
      const touch = event.changedTouches[0];
      finish(event, touch?.clientX ?? lastX, touch?.clientY ?? lastY);
    }

    function onPointerDown(event: PointerEvent) {
      if (active) return;
      if (!event.isPrimary) return;
      begin(event.clientX, event.clientY, event.target, "pointer");
    }

    function onPointerMove(event: PointerEvent) {
      if (!active || input !== "pointer" || !event.isPrimary) return;
      track(event.clientX, event.clientY);
    }

    function onPointerUp(event: PointerEvent) {
      if (!active || input !== "pointer") return;
      finish(event, event.clientX, event.clientY);
    }

    function onClick(event: MouseEvent) {
      if (!consumeSwipeClickSuppression()) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    }

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: false });
    window.addEventListener("touchcancel", onTouchEnd, { passive: false });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: false });
    window.addEventListener("pointercancel", onPointerUp, { passive: false });
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("click", onClick, true);
    };
  }, []);

  return null;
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
    let closing = false;
    let dockSwipe = false;
    let input: "touch" | "pointer" | null = null;

    function startGesture(clientX: number, clientY: number, target: EventTarget | null, kind: "touch" | "pointer") {
      if (!isPhone()) {
        tracking = false;
        input = null;
        return;
      }
      startX = clientX;
      startY = clientY;
      closing = openRef.current && Boolean(dockRef.current?.contains(target as Node));
      input = kind;
      if (openRef.current) {
        tracking = closing;
        return;
      }
      if (gestureBlocked(target)) {
        tracking = false;
        return;
      }
      tracking = inDockEdgeZone(clientX, window.innerWidth, sideRef.current);
    }

    function moveGesture(event: Event, clientX: number, clientY: number) {
      if (!tracking) return;
      const dx = clientX - startX;
      const dy = clientY - startY;
      const closingNow = openRef.current && closing;
      if (isEarlyDockCancel(dx, dy, sideRef.current, closingNow)) {
        cancelIfPossible(event);
      }
      if (!openRef.current && isDockOpenSwipe(dx, dy, sideRef.current)) {
        cancelIfPossible(event);
        tracking = false;
        dockSwipe = true;
        armSwipeClickSuppression();
        setOpen(true);
        return;
      }
      if (openRef.current && closing && isDockCloseSwipe(dx, dy, sideRef.current)) {
        cancelIfPossible(event);
        tracking = false;
        dockSwipe = true;
        armSwipeClickSuppression();
        setOpen(false);
      }
    }

    function endGesture() {
      if (dockSwipe) armSwipeClickSuppression();
      tracking = false;
      closing = false;
      dockSwipe = false;
      input = null;
    }

    function onTouchStart(event: TouchEvent) {
      if (!isPhone() || event.touches.length !== 1) {
        tracking = false;
        input = null;
        return;
      }
      const touch = event.touches[0];
      if (input === "pointer") {
        input = "touch";
        return;
      }
      startGesture(touch.clientX, touch.clientY, event.target, "touch");
    }

    function onTouchMove(event: TouchEvent) {
      if (!tracking || input !== "touch" || event.touches.length !== 1) return;
      const touch = event.touches[0];
      moveGesture(event, touch.clientX, touch.clientY);
    }

    function onPointerDown(event: PointerEvent) {
      if (tracking || input === "touch") return;
      if (!event.isPrimary) return;
      startGesture(event.clientX, event.clientY, event.target, "pointer");
    }

    function onPointerMove(event: PointerEvent) {
      if (!tracking || input !== "pointer" || !event.isPrimary) return;
      moveGesture(event, event.clientX, event.clientY);
    }

    function onPointerEnd() {
      if (input === "touch") return;
      endGesture();
    }

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", endGesture);
    window.addEventListener("touchcancel", endGesture);
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", endGesture);
      window.removeEventListener("touchcancel", endGesture);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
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
          onClick={() => {
            if (swipeClickSuppressionArmed()) {
              consumeSwipeClickSuppression();
              return;
            }
            setOpen(false);
          }}
        />
      )}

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
              aria-label={t(item.key)}
              title={t(item.key)}
              className={cn("mobile-dock-item", on && "is-active", item.test === "create" && "is-create")}
              onClick={() => setOpen(false)}
            >
              <item.icon size={20} />
              {on && <span className="mobile-dock-indicator" aria-hidden="true" />}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function Icon({ children, size = 18 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      {children}
    </svg>
  );
}

function HomeIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z" />
    </Icon>
  );
}
function TopicsIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M5 6h14M5 12h14M5 18h9" strokeLinecap="round" />
    </Icon>
  );
}
function PortfolioIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <rect x="4" y="6" width="16" height="13" rx="2" />
      <path d="M8 6V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1" />
    </Icon>
  );
}
function BoardIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M5 19V10M12 19V5M19 19v-7" strokeLinecap="round" />
    </Icon>
  );
}
function PlusIcon({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </Icon>
  );
}
