"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "./avatar";
import { useI18n } from "./lang";
import { DrawerSettings, useMobileNav } from "./mobile-nav";
import { cn, formatTp } from "@/lib/format";
import { mobileLayoutHint } from "@/lib/mobile-layout";
import {
  armSwipeClickSuppression,
  inDockEdgeZone,
  isDockBlockedTag,
  isDockOpenSwipe,
  isEarlyDockCancel,
  isEarlyOpenDockCancel,
  isHorizontallyScrollableSize,
  isTapGesture,
  nextGestureMax,
  noteSwipeGestureResult,
  openDockSwipeAction,
  shouldAllowClickThroughSuppression,
  shouldArmSuppressionOnCancel,
  shouldSuppressClickAfterSwipe,
  swipeClickSuppressionArmed,
  swipeGestureWasTap,
  type DockSide,
} from "@/lib/mobile-dock";

type DockUser = {
  username: string;
  name: string;
  balance: number;
  avatarColor: string;
  theme?: string;
} | null;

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

function dockIsOpen() {
  return Boolean(document.getElementById("mobile-nav-dock")?.classList.contains("is-open"));
}

function targetInsideDock(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest("#mobile-nav-dock"));
}

function targetOnBackdrop(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest(".mobile-dock-backdrop"));
}

function activePath(pathname: string, match: string) {
  if (match === "/") return pathname === "/";
  return pathname === match || pathname.startsWith(`${match}/`);
}

export function MobileNavChrome({ user, onSignOut }: { user: DockUser; onSignOut: () => void }) {
  const { position, mode } = useMobileNav();
  const [hint, setHint] = useState<string | null>(null);
  const previousMode = useRef(mode);

  useEffect(() => {
    if (previousMode.current === "classic" && mode === "minimal") {
      setHint(mobileLayoutHint(position));
      const timer = window.setTimeout(() => setHint(null), 2200);
      previousMode.current = mode;
      return () => window.clearTimeout(timer);
    }
    previousMode.current = mode;
  }, [mode, position]);

  return (
    <>
      <MobileSwipeClickGuard />
      <MobileDock side={position} mode={mode} user={user} onSignOut={onSignOut} />
      {hint && (
        <div
          className="pointer-events-none fixed inset-x-0 top-[max(12px,env(safe-area-inset-top))] z-[60] flex justify-center px-4 lg:hidden"
          data-testid="mobile-layout-hint"
          role="status"
        >
          <p className="rounded-full border border-line bg-card px-3 py-1.5 text-[12px] text-ink shadow-sheet">{hint}</p>
        </div>
      )}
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
    let startedWhileOpen = false;
    let startedOnBackdrop = false;

    function begin(clientX: number, clientY: number, target: EventTarget | null, kind: "touch" | "pointer") {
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
      startedWhileOpen = dockIsOpen();
      startedOnBackdrop = targetOnBackdrop(target);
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

    function finish(event: Event, clientX: number, clientY: number, cancelled: boolean) {
      if (!active) return;
      track(clientX, clientY);
      active = false;
      input = null;
      const tap = isTapGesture(maxAbsDx, maxAbsDy);
      noteSwipeGestureResult(tap && !cancelled);
      const suppress =
        suppressThisGesture ||
        startedWhileOpen ||
        startedOnBackdrop ||
        (!tap &&
          shouldSuppressClickAfterSwipe({
            dockSwipe: false,
            phone: isPhone(),
            blockedControl: blocked,
            maxAbsDx,
            dx: clientX - startX,
            dy: clientY - startY,
          }));
      if (cancelled) {
        if (
          shouldArmSuppressionOnCancel({
            startedWhileOpen,
            startedOnBackdrop,
            maxAbsDx,
            suppressThisGesture,
          })
        ) {
          armSwipeClickSuppression();
        }
        return;
      }
      if (!suppress) return;
      armSwipeClickSuppression();
      if (!tap) cancelIfPossible(event);
    }

    function onTouchStart(event: TouchEvent) {
      if (!isPhone() || event.touches.length !== 1) {
        if (input === "touch" || input === "pointer") {
          active = false;
          input = null;
        }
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
      finish(event, touch?.clientX ?? lastX, touch?.clientY ?? lastY, false);
    }

    function onTouchCancel(event: TouchEvent) {
      if (!active || input !== "touch") return;
      const touch = event.changedTouches[0];
      finish(event, touch?.clientX ?? lastX, touch?.clientY ?? lastY, true);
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
      finish(event, event.clientX, event.clientY, false);
    }

    function onPointerCancel(event: PointerEvent) {
      if (!active || input !== "pointer") return;
      finish(event, event.clientX, event.clientY, true);
    }

    function onClick(event: MouseEvent) {
      if (
        shouldAllowClickThroughSuppression({
          armed: swipeClickSuppressionArmed(),
          tap: swipeGestureWasTap(),
          insideDock: targetInsideDock(event.target),
          onBackdrop: targetOnBackdrop(event.target),
        })
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    }

    const capturePassive = { capture: true, passive: true } as const;
    const captureActive = { capture: true, passive: false } as const;
    window.addEventListener("touchstart", onTouchStart, capturePassive);
    window.addEventListener("touchmove", onTouchMove, capturePassive);
    window.addEventListener("touchend", onTouchEnd, captureActive);
    window.addEventListener("touchcancel", onTouchCancel, captureActive);
    window.addEventListener("pointerdown", onPointerDown, capturePassive);
    window.addEventListener("pointermove", onPointerMove, capturePassive);
    window.addEventListener("pointerup", onPointerUp, captureActive);
    window.addEventListener("pointercancel", onPointerCancel, captureActive);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("touchstart", onTouchStart, { capture: true });
      window.removeEventListener("touchmove", onTouchMove, { capture: true });
      window.removeEventListener("touchend", onTouchEnd, { capture: true });
      window.removeEventListener("touchcancel", onTouchCancel, { capture: true });
      window.removeEventListener("pointerdown", onPointerDown, { capture: true });
      window.removeEventListener("pointermove", onPointerMove, { capture: true });
      window.removeEventListener("pointerup", onPointerUp, { capture: true });
      window.removeEventListener("pointercancel", onPointerCancel, { capture: true });
      window.removeEventListener("click", onClick, true);
    };
  }, []);

  return null;
}

function MobileDock({
  side,
  mode,
  user,
  onSignOut,
}: {
  side: DockSide;
  mode: "classic" | "minimal";
  user: DockUser;
  onSignOut: () => void;
}) {
  const pathname = usePathname();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);
  const sideRef = useRef(side);
  openRef.current = open;
  sideRef.current = side;

  useEffect(() => {
    setOpen(false);
  }, [pathname, side, mode]);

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
    let lastX = 0;
    let lastY = 0;
    let tracking = false;
    let dockSwipe = false;
    let input: "touch" | "pointer" | null = null;

    function startGesture(clientX: number, clientY: number, target: EventTarget | null, kind: "touch" | "pointer") {
      if (!isPhone()) {
        tracking = false;
        input = null;
        return;
      }
      startX = lastX = clientX;
      startY = lastY = clientY;
      input = kind;
      if (openRef.current) {
        tracking = true;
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
      lastX = clientX;
      lastY = clientY;
      const dx = clientX - startX;
      const dy = clientY - startY;
      if (openRef.current) {
        if (isEarlyOpenDockCancel(dx, dy, sideRef.current)) {
          cancelIfPossible(event);
        }
        const action = openDockSwipeAction(dx, dy, sideRef.current);
        if (!action) return;
        cancelIfPossible(event);
        tracking = false;
        dockSwipe = true;
        armSwipeClickSuppression();
        noteSwipeGestureResult(false);
        if (action === "close") setOpen(false);
        return;
      }
      if (isEarlyDockCancel(dx, dy, sideRef.current, false)) {
        cancelIfPossible(event);
      }
      if (isDockOpenSwipe(dx, dy, sideRef.current)) {
        cancelIfPossible(event);
        tracking = false;
        dockSwipe = true;
        armSwipeClickSuppression();
        noteSwipeGestureResult(false);
        setOpen(true);
      }
    }

    function endGesture(event?: Event) {
      if (tracking && openRef.current) {
        const dx = lastX - startX;
        const dy = lastY - startY;
        const action = openDockSwipeAction(dx, dy, sideRef.current);
        if (action) {
          if (event) cancelIfPossible(event);
          dockSwipe = true;
          armSwipeClickSuppression();
          noteSwipeGestureResult(false);
          if (action === "close") setOpen(false);
        }
      }
      if (dockSwipe) {
        if (event) cancelIfPossible(event);
        armSwipeClickSuppression();
      }
      tracking = false;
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

    function onTouchEnd(event: TouchEvent) {
      if (input === "pointer") return;
      const touch = event.changedTouches[0];
      if (touch) {
        lastX = touch.clientX;
        lastY = touch.clientY;
      }
      endGesture(event);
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

    function onPointerEnd(event: PointerEvent) {
      if (input === "touch") return;
      lastX = event.clientX;
      lastY = event.clientY;
      endGesture(event);
    }

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: false });
    window.addEventListener("touchcancel", onTouchEnd, { passive: false });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerEnd, { passive: false });
    window.addEventListener("pointercancel", onPointerEnd, { passive: false });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
    };
  }, []);

  return (
    <div className="lg:hidden" data-testid="mobile-dock-root" data-side={side} data-mode={mode}>
      {open && (
        <button
          type="button"
          className="mobile-dock-backdrop"
          aria-label={t("closeNavigation")}
          data-testid="mobile-dock-backdrop"
          onClick={() => {
            if (!swipeGestureWasTap()) return;
            setOpen(false);
            armSwipeClickSuppression();
            noteSwipeGestureResult(false);
          }}
        />
      )}

      {mode === "minimal" ? (
        <div
          id="mobile-nav-dock"
          role="dialog"
          className={cn("mobile-drawer", side === "left" && "is-left", open && "is-open")}
          aria-label={t("openNavigation")}
          aria-hidden={!open}
          aria-modal={open}
          data-testid="mobile-drawer"
        >
          <div className="flex items-center gap-2">
            <Link href="/?fy=0" aria-label="TriggerPoint Global" className="shrink-0" onClick={() => setOpen(false)}>
              <svg viewBox="0 0 23 22" className="h-[18px] w-[19px]" aria-hidden="true">
                <g fill="#76B033">
                  <circle cx="3.5" cy="11.5" r="2.5" />
                  <circle cx="12" cy="7.5" r="2" />
                  <circle cx="12" cy="15" r="2" />
                  <circle cx="20" cy="4" r="2" />
                  <circle cx="20" cy="19" r="2" />
                </g>
              </svg>
            </Link>
            {user ? (
              <Link href={`/profile/${user.username}`} className="min-w-0 flex-1" onClick={() => setOpen(false)}>
                <span className="flex items-center gap-1.5">
                  <Avatar name={user.name} color={user.avatarColor} size={22} />
                  <span className="min-w-0">
                    <span className="block truncate text-[11px] font-medium text-ink">@{user.username}</span>
                    <span className="num block truncate text-[10px] text-muted">{formatTp(user.balance, "compact")} TP</span>
                  </span>
                </span>
              </Link>
            ) : (
              <Link href="/signin" className="btn-primary ml-auto h-7 px-2 text-[11px]" onClick={() => setOpen(false)}>
                {t("signIn")}
              </Link>
            )}
          </div>
          {user && (
            <button type="button" className="mt-1.5 w-full rounded-lg px-1.5 py-1 text-left text-[11px] text-secondary hover:bg-pill hover:text-ink" onClick={onSignOut}>
              {t("signOut")}
            </button>
          )}
          <nav className="mt-3 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
            {ITEMS.map((item) => {
              const on = activePath(pathname, item.match);
              return (
                <Link
                  key={item.test}
                  href={item.href}
                  data-testid={`mobile-nav-${item.test}`}
                  tabIndex={open ? 0 : -1}
                  className={cn(
                    "flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-[12px]",
                    on ? "bg-pill font-medium text-ink" : "text-secondary hover:bg-pill hover:text-ink",
                  )}
                  onClick={() => setOpen(false)}
                >
                  <item.icon size={16} />
                  <span className="truncate">{t(item.key)}</span>
                </Link>
              );
            })}
          </nav>
          <DrawerSettings accountTheme={user?.theme} signedIn={!!user} />
        </div>
      ) : (
        <nav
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
      )}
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
