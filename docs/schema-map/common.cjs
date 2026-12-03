// Shared helpers for the schema map scripts. Plain Node (no dependencies of its own).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createRequire } = require("module");

const DAGRE_URL =
  "https://cdnjs.cloudflare.com/ajax/libs/dagre/0.8.5/dagre.min.js";

/** Playwright from ui/node_modules (run `npm ci` in ui/ first). */
function loadPlaywright() {
  const uiRequire = createRequire(
    path.join(__dirname, "..", "..", "ui", "package.json"),
  );
  try {
    return uiRequire("@playwright/test");
  } catch {
    throw new Error(
      'Playwright not found. Run "npm ci" in ui/ and "npx playwright install chromium".',
    );
  }
}

/** Reads <dir>/schema.json and checks it is a table list. */
function readSchema(dir) {
  const file = path.join(dir, "schema.json");
  const list = JSON.parse(fs.readFileSync(file, "utf8"));
  if (
    !Array.isArray(list) ||
    !list.every((t) => t.id && t.s && Array.isArray(t.cols))
  ) {
    throw new Error(file + " is not a schema map table list.");
  }
  return list;
}

/** JSON that is safe to put inside a <script> element. */
const scriptSafeJson = (value) => JSON.stringify(value).replace(/<\//g, "<\\/");

/** dagre.min.js, downloaded once and cached in the OS temp folder. */
async function loadDagre() {
  const cache = path.join(
    os.tmpdir(),
    "apex-hrms-schema-map",
    "dagre-0.8.5.min.js",
  );
  if (!fs.existsSync(cache)) {
    const res = await fetch(DAGRE_URL);
    if (!res.ok)
      throw new Error(`Download of ${DAGRE_URL} failed: ${res.status}`);
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    fs.writeFileSync(cache, await res.text());
  }
  return fs.readFileSync(cache, "utf8");
}

/** Folder argument; defaults to this folder (docs/schema-map), which holds index.html and schema.json. */
function folderArg(usage) {
  const dir = process.argv[2] || __dirname;
  if (!fs.existsSync(path.join(dir, "schema.json"))) {
    console.error(usage);
    process.exit(2);
  }
  return path.resolve(dir);
}

module.exports = {
  loadPlaywright,
  readSchema,
  scriptSafeJson,
  loadDagre,
  folderArg,
};
