import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function run(args, cwd) {
  return spawnSync(node, args, { cwd, encoding: "utf8", timeout: 30000 });
}

test("the harness lockfile is required and a missing integrity hash fails", () => {
  const clean = run([path.join(repo, "harness", "dependency.mjs"), repo], repo);
  if (clean.status !== 0) throw new Error(clean.stderr);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-deps-"));
  try {
    fs.writeFileSync(path.join(dir, "package.json"), `${JSON.stringify({ private: true, dependencies: { left: "1.0.0" } })}\n`);
    const missing = run([path.join(repo, "harness", "dependency.mjs"), dir], repo);
    if (missing.status !== 1 || !missing.stderr.includes("missing package-lock.json")) throw new Error(missing.stderr);
    fs.writeFileSync(
      path.join(dir, "package-lock.json"),
      `${JSON.stringify({
        name: "left",
        lockfileVersion: 3,
        packages: {
          "": { dependencies: { left: "1.0.0" } },
          "node_modules/left": { version: "1.0.0", resolved: "git+https://example.test/left.git" },
        },
      }, null, 2)}\n`,
    );
    const broken = run([path.join(repo, "harness", "dependency.mjs"), dir], repo);
    if (broken.status !== 1 || !broken.stderr.includes("no sha512 integrity") || !broken.stderr.includes("not resolved from https")) {
      throw new Error(broken.stderr);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
