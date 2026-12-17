import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HARNESS_NAME, HARNESS_VERSION, HOOK_COMMAND, REQUIRED_FILES } from "./manifest.mjs";
import { writeReport } from "./report.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");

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

function sourceFor(rel) {
  if (rel === ".cursor/rules/repeated-mistakes.mdc") return path.join(here, "repeated-mistakes.mdc");
  if (!rel.startsWith(".harness/")) fail(`no source for ${rel}`);
  return path.join(here, rel.slice(".harness/".length));
}

const version = fs.readFileSync(path.join(repoRoot, "VERSION"), "utf8").trim();
if (version !== HARNESS_VERSION) fail("VERSION does not match harness/manifest.mjs");
if (!/^\d+\.\d+\.\d+$/.test(version)) fail("VERSION must be major.minor.patch");

const target = process.argv[2];
if (!target) fail("usage: node harness/adopt.mjs <project>");
const root = path.resolve(target);
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) fail(`not a directory: ${root}`);

const ruleDest = path.join(root, ".cursor", "rules", "repeated-mistakes.mdc");
if (fs.existsSync(ruleDest) && !fs.readFileSync(ruleDest, "utf8").includes("software-engineering-harness@")) {
  fail("refusing to replace .cursor/rules/repeated-mistakes.mdc");
}

const hooksDest = path.join(root, ".cursor", "hooks.json");
let hooks = { version: 1, hooks: {} };
if (fs.existsSync(hooksDest)) {
  try {
    hooks = JSON.parse(fs.readFileSync(hooksDest, "utf8"));
  } catch {
    fail("refusing to replace .cursor/hooks.json");
  }
  if (!hooks || hooks.version !== 1 || !hooks.hooks || typeof hooks.hooks !== "object" || Array.isArray(hooks.hooks)) {
    fail("refusing to replace .cursor/hooks.json");
  }
}
function mergeHook(list, command, extra) {
  const kept = Array.isArray(list) ? list.filter((hook) => hook?.command !== command) : [];
  kept.push({ command, ...extra });
  return kept;
}
hooks.hooks.beforeReadFile = mergeHook(hooks.hooks.beforeReadFile, `${HOOK_COMMAND} read`, { timeout: 10 });
hooks.hooks.preToolUse = mergeHook(hooks.hooks.preToolUse, `${HOOK_COMMAND} gate`, { timeout: 10, failClosed: true });
hooks.hooks.beforeShellExecution = mergeHook(hooks.hooks.beforeShellExecution, `${HOOK_COMMAND} shell`, { timeout: 10, failClosed: true });
hooks.hooks.stop = mergeHook(hooks.hooks.stop, HOOK_COMMAND, { timeout: 300, loop_limit: 3 });

const files = {};
const pending = [];
for (const rel of REQUIRED_FILES) {
  const source = sourceFor(rel);
  if (!fs.existsSync(source)) fail(`missing harness source ${rel}`);
  const contents = fs.readFileSync(source);
  if (rel.endsWith("repeated-mistakes.mdc") && !contents.includes(`software-engineering-harness@${version}`)) {
    fail("VERSION does not match harness/repeated-mistakes.mdc");
  }
  pending.push([rel, contents]);
  files[rel] = sha256(contents);
}

for (const [rel, contents] of pending) writeFile(path.join(root, rel), contents);
writeFile(hooksDest, `${JSON.stringify(hooks, null, 2)}\n`);
writeFile(path.join(root, "harness.lock"), `${JSON.stringify({ name: HARNESS_NAME, version, files }, null, 2)}\n`);
const agentsDest = path.join(root, "AGENTS.md");
if (!fs.existsSync(agentsDest)) fs.copyFileSync(path.join(here, "agents.md"), agentsDest);
const cloudDest = path.join(root, ".cursor", "CLOUD.md");
if (!fs.existsSync(cloudDest)) fs.copyFileSync(path.join(here, "cloud.md"), cloudDest);
if (!fs.existsSync(path.join(root, "engineering-report.md"))) writeReport(root);
