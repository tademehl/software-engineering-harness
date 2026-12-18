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

test("both consumers stay inside their own budgets", () => {
  const notes = JSON.parse(fs.readFileSync(path.join(repo, "consumers", "field-notes", "design", "budget.json"), "utf8"));
  const kiln = JSON.parse(fs.readFileSync(path.join(repo, "consumers", "kiln", "design", "budget.json"), "utf8"));
  if (notes.maxDomNodes === kiln.maxDomNodes && notes.maxHtmlBytes === kiln.maxHtmlBytes) {
    throw new Error("consumers share one budget");
  }
  for (const name of ["field-notes", "kiln"]) {
    const result = run([".harness/performance.mjs"], path.join(repo, "consumers", name));
    if (result.status !== 0) throw new Error(`${name} failed\n${result.stderr}\n${result.stdout}`);
    if (!/lcpMs=[1-9]/.test(result.stdout)) throw new Error(`${name} did not measure LCP\n${result.stdout}`);
  }
});

test("extra DOM nodes and extra HTML bytes fail in the browser", () => {
  const notes = copyProject("field-notes");
  const kiln = copyProject("kiln");
  try {
    const notesPage = path.join(notes, "src", "index.html");
    fs.writeFileSync(notesPage, fs.readFileSync(notesPage, "utf8").replace("</body>", `${"<div></div>".repeat(40)}</body>`));
    const notesFailed = run([".harness/performance.mjs"], notes);
    if (notesFailed.status !== 1 || !notesFailed.stderr.includes("DOM nodes exceeds 30")) {
      throw new Error(`DOM budget was not detected\n${notesFailed.stderr}`);
    }
    const kilnPage = path.join(kiln, "src", "index.html");
    fs.writeFileSync(kilnPage, fs.readFileSync(kilnPage, "utf8").replace("</body>", `<p>${"x".repeat(1200)}</p></body>`));
    const kilnFailed = run([".harness/performance.mjs"], kiln);
    if (kilnFailed.status !== 1 || !kilnFailed.stderr.includes("HTML bytes exceeds 1500")) {
      throw new Error(`byte budget was not detected\n${kilnFailed.stderr}`);
    }
  } finally {
    fs.rmSync(notes, { recursive: true, force: true });
    fs.rmSync(kiln, { recursive: true, force: true });
  }
});

test("a dependency directory that is not ignored fails", () => {
  const dir = copyProject("field-notes");
  try {
    fs.mkdirSync(path.join(dir, "node_modules"));
    const failed = run([".harness/performance.mjs"], dir);
    if (failed.status !== 1 || !failed.stderr.includes("node_modules is not gitignored")) {
      throw new Error(`unignored node_modules was not detected\n${failed.stderr}`);
    }
    fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules\n");
    const passed = run([".harness/performance.mjs"], dir);
    if (passed.status !== 0) throw new Error(`gitignored node_modules failed\n${passed.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
