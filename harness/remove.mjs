import fs from "node:fs";
import path from "node:path";

function fail(message) {
  console.error(message);
  process.exit(1);
}

function ownedHooks(file) {
  if (!fs.existsSync(file)) return false;
  const value = JSON.parse(fs.readFileSync(file, "utf8"));
  const stop = value?.hooks?.stop;
  return (
    value?.version === 1 &&
    Object.keys(value.hooks ?? {}).length === 1 &&
    Array.isArray(stop) &&
    stop.length === 1 &&
    stop[0].command === "node .harness/hook.mjs"
  );
}

const target = process.argv[2];
if (!target) fail("usage: node harness/remove.mjs <project>");
const root = path.resolve(target);
const lockPath = path.join(root, "harness.lock");
if (!fs.existsSync(lockPath)) fail("missing harness.lock");
const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
if (lock.name !== "software-engineering-harness") fail("harness.lock is not this harness");

const rule = path.join(root, ".cursor", "rules", "repeated-mistakes.mdc");
if (fs.existsSync(rule) && !fs.readFileSync(rule, "utf8").includes("software-engineering-harness@")) {
  fail("refusing to remove .cursor/rules/repeated-mistakes.mdc");
}

const hooks = path.join(root, ".cursor", "hooks.json");
if (fs.existsSync(hooks) && !ownedHooks(hooks)) fail("refusing to remove .cursor/hooks.json");

for (const rel of [".harness/check.mjs", ".harness/hook.mjs"]) {
  const file = path.join(root, rel);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
const harnessDir = path.join(root, ".harness");
if (fs.existsSync(harnessDir) && fs.readdirSync(harnessDir).length === 0) fs.rmdirSync(harnessDir);
if (fs.existsSync(rule)) fs.unlinkSync(rule);
if (fs.existsSync(hooks)) fs.unlinkSync(hooks);
fs.unlinkSync(lockPath);

for (const dir of [path.join(root, ".cursor", "rules"), path.join(root, ".cursor")]) {
  if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}
