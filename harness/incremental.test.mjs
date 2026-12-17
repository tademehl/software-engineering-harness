import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function run(args, cwd) {
  return spawnSync(node, args, { cwd, encoding: "utf8", timeout: 120000 });
}

test("an incremental run does not qualify a contrast regression", { timeout: 120000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-incremental-"));
  fs.cpSync(path.join(repo, "consumers", "field-notes"), dir, { recursive: true });
  try {
    const tokens = path.join(dir, "design", "tokens.css");
    fs.writeFileSync(tokens, fs.readFileSync(tokens, "utf8").replace("#1c1917", "#dddddd"));
    const wrote = run([".harness/report.mjs", "--write"], dir);
    if (wrote.status !== 0) throw new Error(wrote.stderr || wrote.stdout);
    const fast = run([".harness/run.mjs", "--incremental"], dir);
    if (fast.status !== 0 || !fast.stdout.includes("qualification: incomplete") || fast.stdout.includes('"qualification":"full"')) {
      throw new Error(`incremental claimed a full pass\n${fast.stdout}\n${fast.stderr}`);
    }
    const visual = run([".harness/visual.mjs"], dir);
    if (visual.status !== 1) throw new Error(`full visual check passed\n${visual.stderr}`);
    const audit = run([".harness/audit.mjs", "--incremental"], dir);
    if (audit.status !== 1 || !audit.stderr.includes("incremental is not qualification")) {
      throw new Error(`audit accepted incremental\n${audit.stderr}`);
    }
    const header = ["-----BEGIN ", "PRIVATE KEY-----"].join("");
    fs.writeFileSync(path.join(dir, "secret.txt"), `${header}\n`);
    const secret = run([".harness/run.mjs", "--incremental"], dir);
    if (secret.status !== 1 || !secret.stdout.includes("qualification: incomplete") || !secret.stderr.includes("secret.txt")) {
      throw new Error(`incremental ignored a secret\n${secret.stdout}\n${secret.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
