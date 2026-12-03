"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { CommandPalette } from "./command-palette";
import { KeyboardLayer } from "./keys";
import { LangProvider, LangSwitch, useI18n } from "./lang";
import { cn, formatTp } from "@/lib/format";

export type ShellUser = {
  id: string;
  username: string;
  name: string;
  balance: number;
  avatarColor: string;
  unread: number;
};

const ToastContext = createContext<(message: string) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

const links = [
  { href: "/?fy=0", label: "Home", match: "/", icon: HomeIcon },
  { href: "/topics", label: "Topics", match: "/topics", icon: TopicsIcon },
  { href: "/portfolio", label: "Portfolio", match: "/portfolio", icon: PortfolioIcon },
  { href: "/leaderboard", label: "Leaderboard", match: "/leaderboard", icon: BoardIcon },
  { href: "/notifications", label: "Notifications", match: "/notifications", icon: BellIcon },
];

export function Shell({ user, children }: { user: ShellUser | null; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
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
      <LangProvider>
      <ShellFrame user={user} pathname={pathname} active={active} signOut={signOut} toasts={toasts}>
        {children}
      </ShellFrame>
      </LangProvider>
    </ToastContext.Provider>
  );
}

function ShellFrame({
  user,
  pathname,
  active,
  signOut,
  toasts,
  children,
}: {
  user: ShellUser | null;
  pathname: string;
  active: (match: string) => boolean;
  signOut: () => void;
  toasts: { id: number; message: string }[];
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  if (pathname.startsWith("/embed/")) {
    return <div className="min-h-screen bg-canvas text-ink">{children}</div>;
  }
  const nav = [
    { href: "/?fy=0", label: t("home"), match: "/", test: "home" },
    { href: "/topics", label: t("topics"), match: "/topics", test: "topics" },
    { href: "/portfolio", label: t("portfolio"), match: "/portfolio", test: "portfolio" },
    { href: "/leaderboard", label: t("leaderboard"), match: "/leaderboard", test: "leaderboard" },
    { href: "/notifications", label: t("notifications"), match: "/notifications", test: "notifications" },
  ];
  return (
      <div className="min-h-screen">
        <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-[1240px] items-center gap-4 overflow-x-auto px-4 no-scrollbar lg:gap-6 lg:px-8">
            <Link href="/?fy=0" className="flex items-center gap-2.5">
              <Logo />
              <span>
                <span className="font-display block text-[22px] leading-none text-ink">TriggerPoint</span>
                <span className="brand-kicker text-[10px] font-medium uppercase tracking-[0.22em] text-muted">Global</span>
              </span>
            </Link>
            <nav className="hidden items-center gap-5 md:flex">
              {nav.map((link) => (
                <Link
                  key={link.test}
                  href={link.href}
                  data-testid={`nav-${link.test}`}
                  className={cn("text-sm", active(link.match) ? "text-ink underline decoration-action underline-offset-8" : "text-secondary hover:text-ink")}
                >
                  {link.label}
                  {link.test === "notifications" && user && user.unread > 0 && (
                    <span className="num ml-1 text-[10px] text-action">{user.unread}</span>
                  )}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
              <LangSwitch />
              <ThemeSwitch />
              {user ? (
                <>
                  <Link href={`/profile/${user.username}`} className="num text-sm text-ink" data-testid="user-balance">
                    {formatTp(user.balance, "compact")}
                    <span className="hidden md:inline"> TP</span>
                  </Link>
                  <button type="button" onClick={signOut} className="hidden text-xs text-muted hover:text-ink sm:inline">
                    {t("signOut")}
                  </button>
                </>
              ) : (
                <Link href="/signin" className="btn-primary h-8 px-3 text-xs" data-testid="nav-signin">
                  {t("signIn")}
                </Link>
              )}
              <Link href="/create" className="hidden text-sm text-ink underline decoration-line underline-offset-4 sm:inline" data-testid="nav-create">
                {t("create")}
              </Link>
            </div>
          </div>
        </header>

        <main className="pb-24">{children}</main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-3 px-4 py-6 text-[11px] text-muted lg:px-8">
            <p>{t("play")}</p>
            <Link href="/developers" className="hover:text-ink">API</Link>
          </div>
        </footer>
        <CommandPalette />
        <KeyboardLayer />

        <nav className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-5 border-t border-line bg-canvas lg:hidden">
          {[
            { href: "/?fy=0", label: t("home"), match: "/", icon: HomeIcon },
            { href: "/topics", label: t("topics"), match: "/topics", icon: TopicsIcon },
            { href: "/create", label: t("create"), match: "/create", icon: PlusIcon },
            { href: "/leaderboard", label: t("leaderboard"), match: "/leaderboard", icon: BoardIcon },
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

        <div className="pointer-events-none fixed right-4 top-4 z-50 flex w-[min(100%-2rem,320px)] flex-col gap-2 lg:right-6 lg:top-6">
          {toasts.map((item) => (
            <div key={item.id} className="pointer-events-auto rounded-xl border border-line bg-card px-3.5 py-2.5 text-sm text-ink shadow-sheet">
              {item.message}
            </div>
          ))}
        </div>
      </div>
  );
}

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="11" fill="none" stroke="var(--ink)" strokeWidth="1.2" />
      <circle cx="16" cy="16" r="2" fill="var(--action)" />
      <path d="M16 5v4M16 23v4M5 16h4M23 16h4" stroke="var(--ink)" strokeWidth="1.2" />
    </svg>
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

function ThemeSwitch() {
  const [theme, setTheme] = useState<ThemeId>("atelier");
  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    if (current === "stone" || current === "charcoal" || current === "atelier") setTheme(current);
  }, []);

  return (
    <div role="radiogroup" aria-label="Theme" data-testid="theme-switcher" className="grid grid-cols-3 gap-0.5 rounded-md border border-line p-0.5">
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
            }}
            className={cn("rounded-md px-1.5 py-1 text-[11px] font-medium", on ? "bg-card text-ink shadow-card" : "text-secondary hover:text-ink")}
          >
            <span className="sm:hidden">{item.label.slice(0, 1)}</span>
            <span className="hidden sm:inline">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
