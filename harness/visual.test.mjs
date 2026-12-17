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

test("both consumers pass contrast without sharing a palette", () => {
  const notes = fs.readFileSync(path.join(repo, "consumers", "field-notes", "design", "tokens.css"), "utf8");
  const kiln = fs.readFileSync(path.join(repo, "consumers", "kiln", "design", "tokens.css"), "utf8");
  if (notes === kiln) throw new Error("consumers share one token file");
  for (const name of ["field-notes", "kiln"]) {
    const result = run([".harness/visual.mjs"], path.join(repo, "consumers", name));
    if (result.status !== 0) throw new Error(`${name} failed\n${result.stderr}`);
  }
});

test("low contrast and a missing alt fail", () => {
  const dir = copyProject("kiln");
  try {
    const page = path.join(dir, "src", "index.html");
    const html = fs.readFileSync(page, "utf8").replace(
      "</body>",
      '<p style="color:#cccccc;background:#ffffff">Pale label</p><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" /></body>',
    );
    fs.writeFileSync(page, html);
    const failed = run([".harness/visual.mjs"], dir);
    if (failed.status !== 1) throw new Error(`status ${failed.status}\n${failed.stderr}`);
    if (!failed.stderr.includes("contrast") || !failed.stderr.includes("Pale label")) {
      throw new Error(`contrast was not detected\n${failed.stderr}`);
    }
    if (!failed.stderr.includes("img missing alt")) {
      throw new Error(`missing alt was not detected\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a different palette with passing contrast fails the baseline", () => {
  const dir = copyProject("field-notes");
  try {
    const tokens = path.join(dir, "design", "tokens.css");
    fs.writeFileSync(tokens, fs.readFileSync(tokens, "utf8").replace("#f4f1ea", "#ffffff"));
    const failed = run([".harness/visual.mjs"], dir);
    if (failed.status !== 1 || !failed.stderr.includes("screenshot differs from design/baseline.png")) {
      throw new Error(`baseline accepted a palette change\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
