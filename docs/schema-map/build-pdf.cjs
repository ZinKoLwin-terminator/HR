// Renders the schema map to a printable A4 landscape PDF.
// Usage: node docs/schema-map/build-pdf.cjs <folder with schema.json> [out.pdf]
// Default output: <folder>/APEX-HRMS-Schema-Map.pdf
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  loadPlaywright,
  readSchema,
  scriptSafeJson,
  folderArg,
} = require("./common.cjs");

(async () => {
  const dir = folderArg(
    "Usage: node docs/schema-map/build-pdf.cjs <folder with schema.json> [out.pdf]",
  );
  const outPdf = path.resolve(
    process.argv[3] || path.join(dir, "APEX-HRMS-Schema-Map.pdf"),
  );
  const list = readSchema(dir);

  const tpl = fs.readFileSync(
    path.join(__dirname, "print-template.html"),
    "utf8",
  );
  if (!tpl.includes("/*__DATA__*/"))
    throw new Error("print-template.html has no /*__DATA__*/ placeholder.");
  const html = tpl.replace("/*__DATA__*/", () => scriptSafeJson(list));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "apex-schema-pdf-"));
  const htmlOut = path.join(work, "print.html");
  fs.writeFileSync(htmlOut, html);

  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.error("page error:", e.message));
    // The page loads dagre and the IBM Plex fonts from the internet.
    await page.goto("file:///" + htmlOut.replace(/\\/g, "/"), {
      waitUntil: "networkidle",
    });
    await page.waitForFunction(() => window.__done, null, { timeout: 30000 });
    const done = await page.evaluate(() => window.__done);
    if (done !== true) throw new Error("Rendering failed: " + done);
    await page.pdf({
      path: outPdf,
      format: "A4",
      landscape: true,
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate:
        '<div style="width:100%;font:8px sans-serif;color:#5a6875;padding:0 12mm;display:flex;justify-content:space-between">' +
        '<span>APEX HRMS Schema Map</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
    });
  } finally {
    await browser.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log("wrote", outPdf);
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
