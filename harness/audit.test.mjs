import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function run(args, cwd) {
  return spawnSync(node, args, { cwd, encoding: "utf8", timeout: 60000 });
}

function copyProject(name) {
  const source = path.join(repo, "consumers", name);
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), `harness-${name}-`));
  fs.cpSync(source, dest, { recursive: true });
  return dest;
}

test("both consumers pass an audit that ignores a failure log", () => {
  for (const name of ["field-notes", "kiln"]) {
    const dir = copyProject(name);
    try {
      fs.writeFileSync(path.join(dir, "audit.log"), `${JSON.stringify({ ok: false, lines: ["stale failure"] })}\n`);
      const result = run([".harness/audit.mjs"], dir);
      if (result.status !== 0) throw new Error(`${name} trusted a stale failure\n${result.stderr}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("a success log does not hide a new defect", () => {
  const dir = copyProject("field-notes");
  try {
    fs.writeFileSync(path.join(dir, "audit.log"), `${JSON.stringify({ ok: true })}\n`);
    fs.writeFileSync(path.join(dir, "brand.tokens.css"), ":root {}\n");
    const failed = run([".harness/audit.mjs"], dir);
    if (failed.status !== 1 || !failed.stderr.includes("brand.tokens.css")) {
      throw new Error(`audit trusted the success log\nstatus=${failed.status}\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
