"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { Avatar } from "./avatar";
import { CommandPalette } from "./command-palette";
import { KeyboardLayer } from "./keys";
import { WelcomeSheet } from "./welcome";
import { LangProvider, useI18n } from "./lang";
import { saveAccountPref } from "@/lib/client";
import { cn, formatTp } from "@/lib/format";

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
        <div className="mx-auto flex min-h-screen w-full max-w-[1360px] flex-col lg:flex-row">
        <aside className="sticky top-0 z-30 hidden h-screen w-[248px] shrink-0 flex-col overflow-hidden border-r border-line bg-canvas lg:flex">
          <Link href="/?fy=0" aria-label="TriggerPoint Global" className="flex shrink-0 items-center px-4 pb-2 pt-5">
            <BrandLockup />
          </Link>
          <nav className="mt-4 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3">
            {links.map((link) => (
              <Link
                key={link.test}
                href={link.href}
                data-testid={`nav-${link.test}`}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition",
                  active(link.match) ? "bg-pill font-medium text-ink" : "text-secondary hover:bg-pill hover:text-ink",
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
          </nav>
          <div className="shrink-0 border-t border-line p-3">
            {user ? (
              <div className="rounded-xl bg-pill p-3">
                <Link href={`/profile/${user.username}`} className="flex items-center gap-2.5">
                  <Avatar name={user.name} color={user.avatarColor} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">{user.name}</span>
                    <span className="block truncate text-xs text-secondary">@{user.username}</span>
                  </span>
                </Link>
                <div className="mt-3 flex items-end justify-between">
                  <div>
                    <div className="text-[11px] uppercase tracking-wide text-muted">{t("balance")}</div>
                    <div className="num text-lg font-medium leading-tight text-ink" data-testid="user-balance">
                      {formatTp(user.balance)}
                      <span className="ml-1 text-xs font-normal text-secondary">TP</span>
                    </div>
                  </div>
                  <span className="flex items-center gap-2">
                    <Link href="/settings" className="text-xs text-secondary hover:text-ink">
                      Settings
                    </Link>
                    <button type="button" onClick={signOut} className="text-xs text-secondary hover:text-ink">
                      {t("signOut")}
                    </button>
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Link href="/signin" className="btn-primary w-full" data-testid="nav-signin">
                  {t("signIn")}
                </Link>
                <Link href="/signup" className="btn w-full border border-line bg-card text-ink hover:bg-pill">
                  {t("account")}
                </Link>
              </div>
            )}
            <p className="mt-3 px-1 pb-1 text-[11px] leading-relaxed text-secondary">
              {t("play")}
            </p>
            <Link href="/developers" className="mt-1 block px-1 text-[11px] text-muted hover:text-ink">
              {t("apiReference")}
            </Link>
            <ThemeSwitch accountTheme={user?.theme} signedIn={!!user} />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-canvas px-4 py-3 lg:hidden">
          <div className="flex items-center justify-between gap-2">
          <Link href="/?fy=0" aria-label="TriggerPoint Global" className="flex min-w-0 items-center">
            <BrandLockup />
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
              <>
                <Link href="/signin" className="btn-primary h-8 px-3 text-xs">
                  {t("signIn")}
                </Link>
              </>
            )}
          </div>
          </div>
          <ThemeSwitch accountTheme={user?.theme} signedIn={!!user} />
        </header>

        <main className="min-w-0 flex-1 pb-20 lg:pb-10">{children}</main>
        </div>
        </div>
        <CommandPalette />
        <KeyboardLayer />
        <WelcomeSheet />

        <nav className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-5 border-t border-line bg-canvas lg:hidden">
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

function BrandLockup() {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <svg viewBox="0 0 36 40" className="brand-mark h-7 w-[1.6rem] shrink-0" aria-hidden="true">
        <circle className="brand-dot" cx="4.2" cy="20" r="2.5" />
        <circle className="brand-dot brand-up" cx="12.6" cy="16.1" r="2.5" />
        <circle className="brand-dot brand-up" cx="21" cy="12.2" r="2.5" />
        <circle className="brand-dot brand-up" cx="29.4" cy="8.3" r="2.5" />
        <circle className="brand-dot brand-down" cx="12.6" cy="23.9" r="2.5" />
        <circle className="brand-dot brand-down" cx="21" cy="27.8" r="2.5" />
        <circle className="brand-dot brand-down" cx="29.4" cy="31.7" r="2.5" />
      </svg>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 leading-none">
        <span className="font-sans text-[15px] font-medium tracking-tight text-ink">TriggerPoint</span>
        <span className="font-sans text-[9px] font-medium uppercase tracking-[0.2em] text-ink">GLOBAL</span>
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

export function ThemeSwitch({ accountTheme, signedIn = false }: { accountTheme?: string; signedIn?: boolean }) {
  const [theme, setTheme] = useState<ThemeId>("atelier");
  useEffect(() => {
    const fromAccount = accountTheme === "stone" || accountTheme === "charcoal" || accountTheme === "atelier" ? accountTheme : null;
    const current = fromAccount ?? document.documentElement.dataset.theme;
    if (current === "stone" || current === "charcoal" || current === "atelier") {
      if (fromAccount) applyTheme(fromAccount);
      setTheme(current);
    }
  }, [accountTheme]);

  return (
    <div role="radiogroup" aria-label="Theme" data-testid="theme-switcher" className="mt-2 grid grid-cols-3 gap-0.5 rounded-lg bg-pill p-0.5">
      {THEMES.map((item) => {
        const on = theme === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-testid={`theme-${item.id}`}
            onClick={() => {
              applyTheme(item.id);
              setTheme(item.id);
              if (signedIn) saveAccountPref({ theme: item.id });
            }}
            className={cn("rounded-md px-1 py-1 text-[11px] font-medium", on ? "bg-card text-ink shadow-card" : "text-secondary hover:text-ink")}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
