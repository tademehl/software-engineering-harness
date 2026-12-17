import fs from "node:fs";
import path from "node:path";
import { HARNESS_NAME, HOOK_COMMAND, REQUIRED_FILES } from "./manifest.mjs";
import { safeJoin } from "./check.mjs";

function fail(message) {
  console.error(message);
  process.exit(1);
}

const target = process.argv[2];
if (!target) fail("usage: node harness/remove.mjs <project>");
const root = path.resolve(target);
const lockPath = path.join(root, "harness.lock");
if (!fs.existsSync(lockPath)) fail("missing harness.lock");
let lock;
try {
  lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
} catch {
  fail("harness.lock is not valid JSON");
}
if (lock.name !== HARNESS_NAME) fail("harness.lock is not this harness");

const rule = path.join(root, ".cursor", "rules", "repeated-mistakes.mdc");
if (fs.existsSync(rule) && !fs.readFileSync(rule, "utf8").includes("software-engineering-harness@")) {
  fail("refusing to remove .cursor/rules/repeated-mistakes.mdc");
}

const hooksPath = path.join(root, ".cursor", "hooks.json");
let hooks = null;
if (fs.existsSync(hooksPath)) {
  try {
    hooks = JSON.parse(fs.readFileSync(hooksPath, "utf8"));
  } catch {
    fail("refusing to remove .cursor/hooks.json");
  }
  if (!hooks || hooks.version !== 1 || !hooks.hooks || typeof hooks.hooks !== "object" || Array.isArray(hooks.hooks)) {
    fail("refusing to remove .cursor/hooks.json");
  }
}

for (const rel of REQUIRED_FILES) {
  const file = safeJoin(root, rel);
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
  fs.unlinkSync(file);
}

if (hooks) {
  if (Array.isArray(hooks.hooks.stop)) {
    hooks.hooks.stop = hooks.hooks.stop.filter((hook) => hook?.command !== HOOK_COMMAND);
    if (hooks.hooks.stop.length === 0) delete hooks.hooks.stop;
  }
  if (Object.keys(hooks.hooks).length === 0) fs.unlinkSync(hooksPath);
  else fs.writeFileSync(hooksPath, `${JSON.stringify(hooks, null, 2)}\n`);
}

fs.unlinkSync(lockPath);

for (const dir of [
  path.join(root, ".harness", "vendor"),
  path.join(root, ".harness"),
  path.join(root, ".cursor", "rules"),
  path.join(root, ".cursor"),
]) {
  if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}
