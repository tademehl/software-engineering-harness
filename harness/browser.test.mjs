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

test("both consumers pass in Chrome", () => {
  for (const name of ["field-notes", "kiln"]) {
    const result = run([".harness/browser-check.mjs"], path.join(repo, "consumers", name));
    if (result.status !== 0) throw new Error(`${name} failed\n${result.stderr}${result.stdout}`);
  }
});

test("a control that does not reveal its result fails", () => {
  const dir = copyProject("field-notes");
  try {
    const page = path.join(dir, "src", "index.html");
    const html = fs.readFileSync(page, "utf8").replace(
      'document.querySelector(\'[data-check="result"]\').hidden = false;',
      "void 0;",
    );
    fs.writeFileSync(page, html);
    const failed = run([".harness/browser-check.mjs"], dir);
    if (failed.status !== 1 || !failed.stderr.includes('data-check="result" stayed hidden')) {
      throw new Error(`hidden result was not detected\nstatus=${failed.status}\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an empty title fails", () => {
  const dir = copyProject("kiln");
  try {
    const page = path.join(dir, "src", "index.html");
    fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace("<title>Kiln, this morning</title>", "<title></title>"));
    const failed = run([".harness/browser-check.mjs"], dir);
    if (failed.status !== 1 || !failed.stderr.includes("document title is empty")) {
      throw new Error(`empty title was not detected\nstatus=${failed.status}\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
