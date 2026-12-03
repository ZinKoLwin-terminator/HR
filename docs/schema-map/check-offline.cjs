// Opens index-offline.html with every internet request blocked and checks that the map draws.
// Usage: node docs/schema-map/check-offline.cjs <folder with index-offline.html>
const path = require("path");
const { loadPlaywright } = require("./common.cjs");

(async () => {
  const dir = process.argv[2] || __dirname;
  const file = path.resolve(dir, "index-offline.html").replace(/\\/g, "/");
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1400, height: 900 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/^https?:/, (r) => r.abort());
    await page.goto("file:///" + file);
    await page.waitForFunction(
      () => document.getElementById("status").hidden,
      null,
      { timeout: 15000 },
    );
    const stats = await page.textContent("#stats");
    const modules = await page.locator("#nodes .tbl").count();
    await page.click('.chip[data-module="pay"]');
    await page.waitForTimeout(300);
    const payTables = await page.locator("#nodes .tbl").count();
    console.log("stats:", stats);
    console.log(
      "overview boxes:",
      modules,
      "| payroll diagram tables:",
      payTables,
    );
    if (errors.length || modules === 0 || payTables === 0)
      throw new Error("Check failed. Page errors: " + errors.join("; "));
    console.log("OK: opens offline");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
