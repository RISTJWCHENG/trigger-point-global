import { createHash } from "crypto";
import { readFileSync } from "fs";
import { chromium } from "playwright";

const base = process.env.TPG_BASE || "http://127.0.0.1:3464";
const out = process.env.TPG_SHOTS || "/opt/cursor/artifacts";
const icp = process.env.TPG_ICP === "1";
const prefix = process.env.TPG_PREFIX || (icp ? "r14" : "r13");
const themes = ["atelier", "stone", "charcoal"];
const canvas = { atelier: "#f4f4ef", stone: "#f8f7f4", charcoal: "#141618" };

const shots = [
  ["home", "/?fy=0", async () => {}],
  ["binary", "/market/gta-vi-october-2027", async () => {}],
  ["numeric", "/market/top-film-gross-2027", async (page) => {
    if (page.viewportSize().width < 800) await page.getByTestId("mobile-trade").click();
    await page.evaluate(() => {
      const el = [...document.querySelectorAll("[data-testid=order-limit]")].find((node) => node.getClientRects().length > 0);
      if (!el) throw new Error("no visible limit control");
      el.click();
    });
  }],
  ["filters", "/?fy=0", async (page) => { await page.getByTestId("filters-open").click(); await page.getByTestId("filters-panel").waitFor(); }],
  ["portfolio", "/portfolio", async () => {}],
  ["settings", "/settings", async () => {}],
  ["share", "/market/gta-vi-october-2027", async (page) => { await page.getByTestId("share-open").click(); await page.getByTestId("share-preview").waitFor(); }],
];
if (icp) shots.push(["signin", "/signin", async () => {}]);

const browser = await chromium.launch();
const setup = await browser.newContext();
const login = await setup.newPage();
await login.addInitScript((flag) => {
  localStorage.setItem("tpg-welcomed", "1");
  if (flag) sessionStorage.setItem("tpg-demo", "1");
}, icp);
await login.goto(`${base}/signin`, { waitUntil: "networkidle" });
await login.getByTestId("demo-login").click();
await login.waitForURL((url) => !url.pathname.startsWith("/signin"));
const state = await setup.storageState();
await setup.close();

const files = [];
for (const theme of themes) {
  for (const [width, tag] of [[1440, "desk"], [390, "phone"]]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 1440 ? 1000 : 844 },
      storageState: state,
      colorScheme: theme === "charcoal" ? "dark" : "light",
    });
    await context.addInitScript((flag) => {
      localStorage.setItem("tpg-welcomed", "1");
      if (flag) sessionStorage.setItem("tpg-demo", "1");
    }, icp);
    const page = await context.newPage();
    await page.goto(`${base}/?fy=0`, { waitUntil: icp ? "load" : "networkidle" });
    await page.evaluate(() => {
      const more = [...document.querySelectorAll('[data-testid="nav-more"]')].find((node) => node.getClientRects().length > 0);
      if (more instanceof HTMLElement) more.click();
    });
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="more-menu"]')].some((node) => node.getClientRects().length > 0));
    if (!icp) {
      await Promise.all([
        page.waitForResponse((response) => response.url().includes("/api/settings") && response.request().method() === "POST"),
        page.evaluate((id) => {
          const el = [...document.querySelectorAll(`[data-testid="${id}"]`)].find((node) => node.getClientRects().length > 0);
          if (!el) throw new Error(`no visible ${id}`);
          el.click();
        }, `theme-${theme}`),
      ]);
    } else {
      await page.evaluate((id) => {
        const el = [...document.querySelectorAll(`[data-testid="${id}"]`)].find((node) => node.getClientRects().length > 0);
        if (!el) throw new Error(`no visible ${id}`);
        el.click();
      }, `theme-${theme}`);
    }
    await page.waitForFunction((expected) => document.documentElement.dataset.theme === expected, theme);
    for (const [name, path, act] of shots) {
      await page.goto(`${base}${path}`, { waitUntil: icp ? "load" : "networkidle" });
      if (icp) {
        await page.getByText("Loading the replica").waitFor({ state: "hidden", timeout: 20000 }).catch(() => undefined);
        await page.getByText("Loading market").waitFor({ state: "hidden", timeout: 20000 }).catch(() => undefined);
      }
      await page.waitForFunction((expected) => document.documentElement.dataset.theme === expected, theme);
      const paint = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim().toLowerCase());
      if (paint !== canvas[theme]) throw new Error(`${theme} ${name} canvas is ${paint}`);
      await act(page);
      const file = `${out}/${prefix}-${name}-${theme}-${tag}.png`;
      await page.screenshot({ path: file });
      files.push({ theme, name, tag, file });
    }
    await context.close();
  }
}
await browser.close();

const groups = new Map();
for (const file of files) {
  const key = `${file.name}-${file.tag}`;
  const hash = createHash("sha256").update(readFileSync(file.file)).digest("hex");
  const row = groups.get(key) ?? [];
  row.push({ theme: file.theme, hash });
  groups.set(key, row);
}
let failed = false;
for (const [key, row] of groups) {
  const unique = new Set(row.map((item) => item.hash));
  if (unique.size !== themes.length) {
    failed = true;
    console.error(`identical theme shots: ${key}`, row);
  } else {
    console.log(`themes differ: ${key}`);
  }
}
if (failed) process.exit(1);
console.log("capture ok");
