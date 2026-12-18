import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function copyRepo() {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "harness-mutant-"));
  fs.cpSync(repo, dest, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(repo, src);
      const parts = rel.split(path.sep);
      if (parts.includes(".git") || parts.includes("node_modules") || parts.includes(".next") || parts.includes("dist")) return false;
      return true;
    },
  });
  return dest;
}

function replaceIn(dir, name, from, to) {
  let count = 0;
  const walk = (current) => {
    for (const ent of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === ".git") continue;
        walk(full);
        continue;
      }
      if (ent.name !== name) continue;
      const text = fs.readFileSync(full, "utf8");
      if (!text.includes(from)) continue;
      fs.writeFileSync(full, text.replace(from, to));
      count += 1;
    }
  };
  walk(dir);
  if (count === 0) throw new Error(`mutation did not apply to ${name}`);
  return count;
}

function kill(name, file, from, to, testFile) {
  test(name, { timeout: 180000 }, () => {
    const dir = copyRepo();
    try {
      replaceIn(dir, file, from, to);
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const result = spawnSync(node, ["--test", testFile], { cwd: dir, encoding: "utf8", timeout: 180000, env });
      if (result.status === 0) throw new Error(`mutation survived\n${result.stdout}\n${result.stderr}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

kill(
  "a release check that passes a missing plan is rejected",
  "release.mjs",
  'if (!fs.existsSync(planPath)) return { ok: false, status: "fail", lines: ["release: missing release/plan.json"] };',
  'if (!fs.existsSync(planPath)) return { ok: true, status: "pass", lines: [] };',
  "harness/release.test.mjs",
);

kill(
  "a security check that ignores findings is rejected",
  "security.mjs",
  "return { ok: lines.length === 0, status: lines.length === 0 ? \"pass\" : \"fail\", lines };",
  "return { ok: true, status: \"pass\", lines: [] };",
  "harness/security.test.mjs",
);

kill(
  "a pin check that accepts an empty manifest is rejected",
  "check.mjs",
  "for (const rel of REQUIRED_FILES) {\n    if (typeof files[rel] !== \"string\" || files[rel] === \"\") {",
  "for (const rel of []) {\n    if (typeof files[rel] !== \"string\" || files[rel] === \"\") {",
  "harness/check.test.mjs",
);

kill(
  "a visual diff that accepts every screenshot is rejected",
  "visual.mjs",
  "else if (compared.ratio > MAX_DIFF_RATIO || compared.mean > 2) {",
  "else if (false) {",
  "harness/visual.test.mjs",
);

kill(
  "a performance result with no measured LCP is rejected",
  "performance.mjs",
  "lcpMs: Number(painted?.lcp),",
  "lcpMs: 0,",
  "harness/performance.test.mjs",
);

kill(
  "a qualification that ignores an unexpected change is rejected",
  "audit.mjs",
  "for (const line of unexpectedLines(before.lines, after.lines)) {",
  "for (const line of []) {",
  "harness/audit.test.mjs",
);

kill(
  "an incremental run that claims full qualification is rejected",
  "run.mjs",
  'if (incremental) console.log("qualification: incomplete");',
  'if (incremental) console.log("qualification: full");',
  "harness/incremental.test.mjs",
);
