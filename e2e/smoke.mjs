import { chromium } from "playwright";

const base = process.env.TPG_BASE ?? "http://127.0.0.1:3464";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const failures = [];

function check(name, ok) {
  if (!ok) failures.push(name);
}

async function dismissWelcome() {
  const button = page.getByTestId("welcome-dismiss");
  if (await button.isVisible().catch(() => false)) await button.click();
}

await page.goto(`${base}/signin`, { waitUntil: "networkidle" });
await dismissWelcome();
await page.getByTestId("demo-login").click();
await page.waitForURL((url) => !url.pathname.startsWith("/signin"));
await dismissWelcome();
check("signed in", !page.url().includes("/signin"));

await page.goto(`${base}/market/gta-vi-october-2027`, { waitUntil: "networkidle" });
await dismissWelcome();
await page.getByTestId("bet-amount").fill("10");
await page.getByTestId("bet-submit").click();
await page.getByTestId("trade-note").waitFor({ timeout: 10000 });
check("trade", (await page.getByTestId("trade-note").innerText()).includes("Filled"));

const title = `Will the smoke test ${Date.now()} stay unique through the close?`;
await page.goto(`${base}/create`, { waitUntil: "networkidle" });
await dismissWelcome();
await page.getByTestId("create-question").fill(title);
await page.getByTestId("create-description").fill("Resolves YES if this automated smoke market is settled by its creator. The source is this test.");
await page.getByTestId("create-submit").click();
await page.waitForURL(/\/market\//);
check("created", page.url().includes("/market/"));

await page.getByTestId("comment-body").fill("Smoke note with **bold** and @elena.");
await page.getByTestId("comment-submit").click();
await page.getByText("Smoke note").waitFor();
check("comment", await page.getByText("Smoke note").isVisible());

await page.getByTestId("resolve-open").click();
await page.getByTestId("resolve-yes").click();
await page.getByTestId("resolve-confirm").click();
await page.getByRole("heading", { name: "Resolved YES" }).waitFor({ timeout: 10000 });
check("resolved", await page.getByRole("heading", { name: "Resolved YES" }).isVisible());

await page.goto(`${base}/?fy=0`, { waitUntil: "networkidle" });
await dismissWelcome();
await page.getByTestId("search").fill("topic:culture");
await page.keyboard.press("Enter");
await page.waitForURL(/topic=culture/);
check("search filter", (await page.getByTestId("market-card").count()) >= 1);

await browser.close();
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("smoke ok");
