import { createElement } from "react";
import { readFileSync } from "fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MoreMenu, MoreMenuPanel } from "./more-menu";

vi.mock("next/link", () => {
  const React = require("react") as typeof import("react");
  return {
    default: ({ href, children, ...props }: { href: string; children?: React.ReactNode }) =>
      React.createElement("a", { ...props, href }, children),
  };
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

const signedOut = null;
const signedIn = { name: "Elena Voss", username: "elena", theme: "atelier" };

describe("More menu", () => {
  it("lists sign-in when closed content is opened, and the account when someone is signed in", () => {
    const closed = renderToStaticMarkup(createElement(MoreMenu, { user: signedOut, onSignOut: () => undefined, variant: "row" }));
    expect(closed).toContain("More");
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).toContain('aria-haspopup="dialog"');
    expect(closed).not.toContain("Create account");
    expect(closed).not.toContain('data-testid="more-menu"');

    const guest = renderToStaticMarkup(
      createElement(MoreMenuPanel, {
        user: signedOut,
        menuId: "more-guest",
        onSignOut: () => undefined,
        onNavigate: () => undefined,
        onEscape: () => undefined,
      }),
    );
    expect(guest).toContain('role="dialog"');
    expect(guest).toContain('href="/signin"');
    expect(guest).toContain("Sign in");
    expect(guest).toContain('href="/signup"');
    expect(guest).toContain("Create account");
    expect(guest).not.toContain("Sign out");
    expect(guest).toContain("Atelier");
    expect(guest).toContain("Stone");
    expect(guest).toContain("Charcoal");
    expect(guest).toContain("Navigation");
    expect(guest).toContain("Right");
    expect(guest).toContain("Left");
    expect(guest).not.toContain("Bottom");
    expect(guest).not.toContain('data-testid="more-menu-nav"');
    expect(guest).toContain('href="/developers"');
    expect(guest).toContain("API reference");
    expect(guest).toContain("Play-money markets. TP has no cash value.");

    const member = renderToStaticMarkup(
      createElement(MoreMenuPanel, {
        user: signedIn,
        menuId: "more-member",
        onSignOut: () => undefined,
        onNavigate: () => undefined,
        onEscape: () => undefined,
      }),
    );
    expect(member).toContain("Elena Voss");
    expect(member).toContain("@elena");
    expect(member).toContain('href="/profile/elena"');
    expect(member).toContain('href="/settings"');
    expect(member).toContain("Settings");
    expect(member).toContain("Sign out");
    expect(member).not.toContain("Create account");
    expect(member).toContain("API reference");
    expect(member).toContain("Play-money markets. TP has no cash value.");
    expect(member).not.toContain('data-testid="more-menu-nav"');

    const phone = renderToStaticMarkup(
      createElement(MoreMenuPanel, {
        user: signedOut,
        menuId: "more-phone",
        variant: "icon",
        onSignOut: () => undefined,
        onNavigate: () => undefined,
        onEscape: () => undefined,
      }),
    );
    expect(phone).toContain('data-testid="more-menu-nav"');
    expect(phone).toContain('data-testid="more-nav-home"');
    expect(phone).toContain('data-testid="more-nav-topics"');
    expect(phone).toContain('data-testid="more-nav-create"');
    expect(phone).toContain('data-testid="more-nav-board"');
    expect(phone).toContain('data-testid="more-nav-portfolio"');
    expect(phone).toContain("Home");
    expect(phone).toContain("Topics");
    expect(phone).toContain("Create");
    expect(phone).toContain("Board");
    expect(phone).toContain("Portfolio");
    expect(phone).toContain("Atelier");
    expect(phone).toContain("Right");
    expect(phone).toContain("Left");
    expect(phone).toContain("Classic");
    expect(phone).toContain("Minimal");
    expect(phone).toContain('data-testid="mobile-layout-mode-classic"');
    expect(phone).toContain('data-testid="mobile-layout-mode-minimal"');
    expect(phone).not.toContain("Bottom");
    expect(phone).not.toContain('data-testid="mobile-nav-pos-bottom"');
  });
});

describe("static mark", () => {
  it("keeps the green dots and drops the animated fork", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).not.toMatch(/@keyframes brand-/);
    expect(css).not.toMatch(/brand-up|brand-down|brand-dot/);
    const mark = readFileSync("public/brand/triggerpoint-logo-mark.svg", "utf8");
    expect(mark).toContain('fill="#76B033"');
    expect(mark).toContain('cx="3.5" cy="11.5" r="2.5"');
    expect(mark).toContain('cx="12" cy="7.5" r="2"');
    expect(mark).toContain('cx="12" cy="15" r="2"');
    expect(mark).toContain('cx="20" cy="4" r="2"');
    expect(mark).toContain('cx="20" cy="19" r="2"');
    const word = readFileSync("public/brand/triggerpoint-wordmark.svg", "utf8");
    expect(word).toContain('fill="#9DBC22"');
    expect(word).toContain('fill="#748D5B"');
    expect(word).toContain("GLOBAL");
    expect(word).not.toContain("animate");
    for (const name of ["favicon.svg", "brand/triggerpoint-logo-mark.svg", "brand/triggerpoint-logo-mark-transparent.svg", "brand/triggerpoint-wordmark.svg"]) {
      expect(readFileSync(`icp/public/${name}`, "utf8")).toBe(readFileSync(`public/${name}`, "utf8"));
    }
  });
});
