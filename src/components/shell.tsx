"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useState } from "react";
import { CommandPalette } from "./command-palette";
import { KeyboardLayer } from "./keys";
import { MoreMenu } from "./more-menu";
import { WelcomeSheet } from "./welcome";
import { LangProvider, useI18n } from "./lang";
import { cn, formatTp } from "@/lib/format";

export { ThemeSwitch } from "./theme-switch";

export type ShellUser = {
  id: string;
  username: string;
  name: string;
  balance: number;
  avatarColor: string;
  unread: number;
  lang?: string;
  theme?: string;
};

const ToastContext = createContext<(message: string) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

const links = [
  { href: "/?fy=0", key: "home", match: "/", icon: HomeIcon, test: "home" },
  { href: "/topics", key: "topics", match: "/topics", icon: TopicsIcon, test: "topics" },
  { href: "/portfolio", key: "portfolio", match: "/portfolio", icon: PortfolioIcon, test: "portfolio" },
  { href: "/leaderboard", key: "leaderboard", match: "/leaderboard", icon: BoardIcon, test: "leaderboard" },
  { href: "/notifications", key: "notifications", match: "/notifications", icon: BellIcon, test: "notifications" },
] as const;

export function Shell({ user, children }: { user: ShellUser | null; children: React.ReactNode }) {
  return (
    <LangProvider accountLang={user?.lang} signedIn={!!user}>
      <ShellBody user={user}>{children}</ShellBody>
    </LangProvider>
  );
}

function ShellBody({ user, children }: { user: ShellUser | null; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const [toasts, setToasts] = useState<{ id: number; message: string }[]>([]);
  if (pathname.startsWith("/embed/")) {
    return <div className="min-h-screen bg-canvas text-ink">{children}</div>;
  }

  function toast(message: string) {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, message }]);
    setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 3200);
  }

  function active(match: string) {
    if (match === "/") return pathname === "/";
    return pathname === match || pathname.startsWith(`${match}/`);
  }

  async function signOut() {
    await fetch("/api/auth/signout", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  return (
    <ToastContext.Provider value={toast}>
      <div className="min-h-screen">
        <div data-testid="app-shell" className="mx-auto flex min-h-screen w-full max-w-[1440px] flex-col lg:grid lg:grid-cols-12">
        <aside data-testid="app-sidebar" className="sticky top-0 z-30 hidden h-screen w-full min-w-0 flex-col overflow-visible border-r border-line bg-canvas lg:col-span-2 lg:flex">
          <div className="shrink-0 px-3 pb-1 pt-5">
            <Link href="/?fy=0" aria-label="TriggerPoint Global" className="flex min-w-0 items-center px-2.5" data-testid="brand-lockup">
              <BrandLockup />
            </Link>
          </div>
          <nav className="mt-4 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3">
            {links.map((link) => (
              <Link
                key={link.test}
                href={link.href}
                data-testid={`nav-${link.test}`}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition",
                  active(link.match) ? "bg-pill text-ink" : "text-secondary hover:bg-pill hover:text-ink",
                )}
              >
                <link.icon />
                <span className="flex-1">{t(link.key)}</span>
                {link.test === "notifications" && user && user.unread > 0 && (
                  <span className="num rounded-full bg-actionDeep px-1.5 py-0.5 text-[10px] font-medium text-[var(--action-ink)]">
                    {user.unread}
                  </span>
                )}
              </Link>
            ))}
            <Link href="/create" className="btn-primary mt-3 w-full" data-testid="nav-create">
              {t("create")}
            </Link>
            <MoreMenu user={user} onSignOut={signOut} variant="row" />
          </nav>
        </aside>

        <div className="flex min-w-0 flex-col lg:col-span-10">
        <header className="sticky top-0 z-30 border-b border-line bg-canvas px-4 py-3 lg:hidden">
          <div className="flex items-center justify-between gap-2">
          <Link href="/?fy=0" aria-label="TriggerPoint Global" className="flex min-w-0 items-center">
            <BrandLockup size="phone" />
          </Link>
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <Link href="/notifications" className="relative rounded-lg p-2 text-secondary hover:bg-pill" aria-label="Notifications">
                  <BellIcon />
                  {user.unread > 0 && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-action" />}
                </Link>
                <Link href="/portfolio" className="num rounded-full bg-pill px-2.5 py-1 text-xs font-medium text-ink" data-testid="user-balance-mobile">
                  {formatTp(user.balance, "compact")} TP
                </Link>
              </>
            ) : (
              <Link href="/signin" className="btn-primary h-8 px-3 text-xs">
                {t("signIn")}
              </Link>
            )}
            <MoreMenu user={user} onSignOut={signOut} variant="icon" />
          </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-10">{children}</main>
        </div>
        </div>
        <CommandPalette />
        <KeyboardLayer />
        <WelcomeSheet />

        <nav className="fixed inset-x-0 bottom-0 z-40 grid h-[calc(4rem+env(safe-area-inset-bottom))] grid-cols-5 border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] lg:hidden">
          {[
            { href: "/?fy=0", label: t("home"), match: "/", icon: HomeIcon },
            { href: "/topics", label: t("topics"), match: "/topics", icon: TopicsIcon },
            { href: "/create", label: t("createShort"), match: "/create", icon: PlusIcon },
            { href: "/leaderboard", label: t("board"), match: "/leaderboard", icon: BoardIcon },
            { href: "/portfolio", label: t("portfolio"), match: "/portfolio", icon: PortfolioIcon },
          ].map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center gap-1 text-[10px]",
                active(item.match) ? "text-ink" : "text-muted",
              )}
            >
              <item.icon />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="pointer-events-none fixed right-4 top-4 z-50 flex w-[min(100%-2rem,320px)] flex-col gap-2 lg:right-6 lg:top-6" role="status" aria-live="polite">
          {toasts.map((item) => (
            <div key={item.id} className="pointer-events-auto rounded-xl border border-line bg-card px-3.5 py-2.5 text-sm text-ink shadow-sheet">
              {item.message}
            </div>
          ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

function BrandLockup({ size = "desk" }: { size?: "desk" | "phone" }) {
  return (
    <span className={cn("flex min-w-0 items-center", size === "phone" ? "gap-1.5" : "gap-2")}>
      <svg viewBox="0 0 23 22" className={cn("shrink-0", size === "phone" ? "h-[18px] w-[19px]" : "h-[22px] w-[23px]")} aria-hidden="true">
        <g fill="#76B033">
          <circle cx="3.5" cy="11.5" r="2.5" />
          <circle cx="12" cy="7.5" r="2" />
          <circle cx="12" cy="15" r="2" />
          <circle cx="20" cy="4" r="2" />
          <circle cx="20" cy="19" r="2" />
        </g>
      </svg>
      <span className={cn("flex shrink-0 items-baseline whitespace-nowrap font-normal leading-none", size === "phone" ? "text-[13px]" : "text-[15px]")}>
        <span style={{ color: "#9DBC22" }}>TriggerPoint</span>
        <span className="ml-[0.4em] text-[0.45em] uppercase tracking-normal" style={{ color: "#748D5B" }}>
          GLOBAL
        </span>
      </span>
    </span>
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
function BellIcon() {
  return (
    <Icon>
      <path d="M6 16h12l-1.2-2.2a6 6 0 0 1-.8-3V9a4 4 0 1 0-8 0v1.8a6 6 0 0 1-.8 3L6 16Z" />
      <path d="M10 16a2 2 0 0 0 4 0" />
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

