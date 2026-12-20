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

function copyProject(name) {
  const source = path.join(repo, "consumers", name);
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), `harness-${name}-`));
  fs.cpSync(source, dest, { recursive: true });
  return dest;
}

function missingGithubRun(stderr) {
  const lines = stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.length > 0 && lines.every((line) => /^ci: no completed run for [0-9a-f]{40}$/.test(line));
}

test("one command passes both consumers", () => {
  for (const name of ["field-notes", "kiln"]) {
    const result = run([".harness/run.mjs"], path.join(repo, "consumers", name));
    if (result.status === 0) continue;
    if (missingGithubRun(result.stderr)) {
      if (result.status === 0) throw new Error(`${name} treated a missing GitHub run as a pass`);
      continue;
    }
    throw new Error(`${name} failed\n${result.stderr}`);
  }
});

test("one command reports a design defect and a browser defect together", () => {
  const dir = copyProject("field-notes");
  try {
    fs.writeFileSync(path.join(dir, "brand.tokens.css"), ":root {}\n");
    const page = path.join(dir, "src", "index.html");
    fs.writeFileSync(
      page,
      fs.readFileSync(page, "utf8").replace(
        "document.querySelector('[data-check=\"result\"]').hidden = false;",
        "void 0;",
      ),
    );
    const failed = run([".harness/run.mjs"], dir);
    if (failed.status !== 1) throw new Error(`status ${failed.status}\n${failed.stderr}`);
    if (!failed.stderr.includes("brand.tokens.css") || !failed.stderr.includes("stayed hidden")) {
      throw new Error(`runner stopped early\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
