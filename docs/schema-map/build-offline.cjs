// Makes a single-file copy of the schema map that opens by double-click (file://), with no internet.
// The interactive index.html loads schema.json with fetch(), which browsers block on file://.
// This inlines schema.json and the dagre layout library into <folder>/index-offline.html.
// Usage: node docs/schema-map/build-offline.cjs <folder with index.html and schema.json>
const fs = require("fs");
const path = require("path");
const {
  readSchema,
  scriptSafeJson,
  loadDagre,
  folderArg,
} = require("./common.cjs");

const DAGRE_TAG =
  '<script src="https://cdnjs.cloudflare.com/ajax/libs/dagre/0.8.5/dagre.min.js"></script>';
const FETCH_LINE =
  "try { const res = await fetch('schema.json'); if (!res.ok) throw new Error(res.status); list = await res.json(); }";
const INLINE_LINE =
  "try { list = JSON.parse(document.getElementById('schema-data').textContent); }";

(async () => {
  const dir = folderArg(
    "Usage: node docs/schema-map/build-offline.cjs <folder with index.html and schema.json>",
  );
  let html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  const list = readSchema(dir);
  const dagre = (await loadDagre()).replace(/<\/script/gi, "<\\/script");

  const swap = (from, to) => {
    if (!html.includes(from))
      throw new Error(
        "index.html changed; could not find: " + from.slice(0, 70) + "…",
      );
    html = html.split(from).join(to);
  };
  swap(
    DAGRE_TAG,
    `<script>${dagre}</script>\n<script id="schema-data" type="application/json">${scriptSafeJson(list)}</script>`,
  );
  swap(FETCH_LINE, INLINE_LINE);

  const out = path.join(dir, "index-offline.html");
  fs.writeFileSync(out, html);
  console.log("wrote", out, `(${Math.round(fs.statSync(out).size / 1024)} KB)`);
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
