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

function copyProject(name) {
  const source = path.join(repo, "consumers", name);
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), `harness-${name}-`));
  fs.cpSync(source, dest, { recursive: true });
  return dest;
}

test("both consumers round-trip a deploy and its rollback", () => {
  const notes = fs.readFileSync(path.join(repo, "consumers", "field-notes", "release", "plan.json"), "utf8");
  const kiln = fs.readFileSync(path.join(repo, "consumers", "kiln", "release", "plan.json"), "utf8");
  if (notes === kiln) throw new Error("consumers share one release plan");
  for (const name of ["field-notes", "kiln"]) {
    const result = run([".harness/release.mjs"], path.join(repo, "consumers", name));
    if (result.status !== 0) throw new Error(`${name} failed\n${result.stderr}`);
  }
});

test("a rollback that leaves state behind fails", () => {
  const dir = copyProject("kiln");
  try {
    fs.writeFileSync(path.join(dir, "release", "withdraw-cone.mjs"), "process.exit(0);\n");
    const failed = run([".harness/release.mjs"], dir);
    if (failed.status !== 1 || !failed.stderr.includes("rollback did not restore the previous state")) {
      throw new Error(`bad rollback was not detected\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a step with no rollback fails before it runs", () => {
  const dir = copyProject("field-notes");
  try {
    const plan = JSON.parse(fs.readFileSync(path.join(dir, "release", "plan.json"), "utf8"));
    delete plan.steps[0].rollback;
    fs.writeFileSync(path.join(dir, "release", "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
    const failed = run([".harness/release.mjs"], dir);
    if (failed.status !== 1 || !failed.stderr.includes("publish-note is missing rollback")) {
      throw new Error(`missing rollback was not detected\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
