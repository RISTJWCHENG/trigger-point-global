import { chromium } from "playwright";

const base = process.env.TPG_BASE ?? "http://127.0.0.1:3464";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const failures = [];

function check(name, ok) {
  if (!ok) failures.push(name);
}

await page.goto(`${base}/signin`, { waitUntil: "networkidle" });
await page.getByTestId("demo-login").click();
await page.waitForURL((url) => !url.pathname.startsWith("/signin"));
check("signed in", page.url().includes("fy=0") || !page.url().includes("/signin"));

await page.goto(`${base}/?fy=0`, { waitUntil: "networkidle" });
check("feed card", await page.getByTestId("market-card").first().isVisible());

await page.goto(`${base}/market/fed-cuts-june-2027`, { waitUntil: "networkidle" });
check("trade panel", await page.getByTestId("bet-panel").isVisible());
check("brief", await page.getByTestId("market-brief").isVisible());

await page.goto(`${base}/topics`, { waitUntil: "networkidle" });
check("culture card", (await page.getByRole("heading", { name: "Culture" }).count()) > 0);

await page.goto(`${base}/topics/culture`, { waitUntil: "networkidle" });
check("culture market", (await page.getByTestId("market-card").count()) >= 3);

await browser.close();
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("smoke ok");
