import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const version = fs.readFileSync(path.join(repoRoot, "VERSION"), "utf8").trim();
const ruleRel = path.join(".cursor", "rules", "repeated-mistakes.mdc");
const copies = [
  ["check.mjs", path.join(".harness", "check.mjs")],
  ["hook.mjs", path.join(".harness", "hook.mjs")],
  ["browser.mjs", path.join(".harness", "browser.mjs")],
  ["browser-check.mjs", path.join(".harness", "browser-check.mjs")],
  ["run.mjs", path.join(".harness", "run.mjs")],
  ["architecture.mjs", path.join(".harness", "architecture.mjs")],
  ["visual.mjs", path.join(".harness", "visual.mjs")],
  ["performance.mjs", path.join(".harness", "performance.mjs")],
  ["security.mjs", path.join(".harness", "security.mjs")],
  ["release.mjs", path.join(".harness", "release.mjs")],
  ["audit.mjs", path.join(".harness", "audit.mjs")],
];

const hooks = {
  version: 1,
  hooks: {
    stop: [{ command: "node .harness/hook.mjs", timeout: 120, loop_limit: 3 }],
  },
};

function fail(message) {
  console.error(message);
  process.exit(1);
}

function writeFile(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function sha256(contents) {
  return crypto.createHash("sha256").update(contents).digest("hex");
}

function isOurHooks(value) {
  if (!value || value.version !== 1) return false;
  const names = Object.keys(value.hooks ?? {});
  if (names.length !== 1 || names[0] !== "stop") return false;
  const stop = value.hooks.stop;
  if (!Array.isArray(stop) || stop.length !== 1) return false;
  const hook = stop[0];
  return hook.command === "node .harness/hook.mjs";
}

if (!/^\d+\.\d+\.\d+$/.test(version)) fail("VERSION must be major.minor.patch");
const target = process.argv[2];
if (!target) fail("usage: node harness/adopt.mjs <project>");
const root = path.resolve(target);
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) fail(`not a directory: ${root}`);

const rule = fs.readFileSync(path.join(here, "repeated-mistakes.mdc"));
if (!rule.includes(`software-engineering-harness@${version}`)) {
  fail("VERSION does not match harness/repeated-mistakes.mdc");
}

const ruleDest = path.join(root, ruleRel);
if (fs.existsSync(ruleDest)) {
  const existing = fs.readFileSync(ruleDest, "utf8");
  if (!existing.includes("software-engineering-harness@")) {
    fail(`refusing to replace ${ruleRel}`);
  }
}

const hooksDest = path.join(root, ".cursor", "hooks.json");
if (fs.existsSync(hooksDest)) {
  const existing = JSON.parse(fs.readFileSync(hooksDest, "utf8"));
  if (!isOurHooks(existing)) fail("refusing to replace .cursor/hooks.json");
}

const files = {};
const keep = new Set();
for (const [sourceName, rel] of copies) {
  const contents = fs.readFileSync(path.join(here, sourceName));
  const posix = rel.split(path.sep).join("/");
  writeFile(path.join(root, rel), contents);
  files[posix] = sha256(contents);
  keep.add(posix);
}
const harnessDir = path.join(root, ".harness");
if (fs.existsSync(harnessDir)) {
  for (const name of fs.readdirSync(harnessDir)) {
    const rel = `.harness/${name}`;
    if (!keep.has(rel) && fs.statSync(path.join(harnessDir, name)).isFile()) {
      fs.unlinkSync(path.join(harnessDir, name));
    }
  }
}

writeFile(ruleDest, rule);
writeFile(hooksDest, `${JSON.stringify(hooks, null, 2)}\n`);
writeFile(
  path.join(root, "harness.lock"),
  `${JSON.stringify({ name: "software-engineering-harness", version, files }, null, 2)}\n`,
);
