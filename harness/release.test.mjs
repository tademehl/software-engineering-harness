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

test("a missing plan, a no-op deploy, and a write outside the isolated state fail", () => {
  const missing = fs.mkdtempSync(path.join(os.tmpdir(), "harness-noplan-"));
  const noop = copyProject("field-notes");
  const outside = copyProject("kiln");
  try {
    const missingResult = run([path.join(repo, ".harness", "release.mjs"), missing], repo);
    if (missingResult.status !== 1 || !missingResult.stderr.includes("missing release/plan.json")) {
      throw new Error(`missing plan passed\n${missingResult.stderr}`);
    }
    fs.writeFileSync(path.join(noop, "release", "publish-note.mjs"), "process.exit(0);\n");
    fs.writeFileSync(path.join(noop, "release", "unpublish-note.mjs"), "process.exit(0);\n");
    fs.writeFileSync(path.join(noop, "release", "verify-note.mjs"), "process.exit(1);\n");
    const noopResult = run([".harness/release.mjs"], noop);
    if (noopResult.status !== 1 || !noopResult.stderr.includes("did not change isolated state")) {
      throw new Error(`no-op deploy passed\n${noopResult.stderr}`);
    }
    fs.writeFileSync(
      path.join(outside, "release", "record-cone.mjs"),
      'import fs from "node:fs";\nimport path from "node:path";\nimport { fileURLToPath } from "node:url";\nconst project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");\nfs.writeFileSync(path.join(project, "SHIPPED"), "x");\nfs.writeFileSync(path.join(process.argv[2], "marker"), "x");\n',
    );
    const outsideResult = run([".harness/release.mjs"], outside);
    if (outsideResult.status !== 1 || !outsideResult.stderr.includes("changed the project")) {
      throw new Error(`outside write passed\n${outsideResult.stderr}`);
    }
  } finally {
    fs.rmSync(missing, { recursive: true, force: true });
    fs.rmSync(noop, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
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
