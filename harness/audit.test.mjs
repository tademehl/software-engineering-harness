import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function run(args, cwd) {
  return spawnSync(node, args, { cwd, encoding: "utf8", timeout: 180000 });
}

function git(args, cwd) {
  return spawnSync("git", ["-c", "user.email=harness@example.com", "-c", "user.name=harness", ...args], {
    cwd,
    encoding: "utf8",
  });
}

function copyProject(name) {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), `harness-${name}-`));
  fs.cpSync(path.join(repo, "consumers", name), dest, { recursive: true });
  git(["init"], dest);
  git(["add", "-A"], dest);
  const committed = git(["commit", "-m", "pin"], dest);
  if (committed.status !== 0) throw new Error(committed.stderr);
  return dest;
}

test("an audit is bound to the committed revision and ignores a saved log", { timeout: 180000 }, () => {
  const dir = copyProject("field-notes");
  try {
    const fake = { ok: true, revision: "0".repeat(40), qualification: "full" };
    fs.writeFileSync(path.join(dir, "audit-evidence.json"), `${JSON.stringify(fake)}\n`);
    git(["add", "-A"], dir);
    git(["commit", "-m", "evidence"], dir);
    const result = run([".harness/audit.mjs"], dir);
    if (result.status !== 0) throw new Error(`${result.stderr}\n${result.stdout}`);
    const evidence = JSON.parse(result.stdout);
    const head = git(["rev-parse", "HEAD"], dir).stdout.trim();
    if (evidence.revision !== head || evidence.revision === fake.revision) throw new Error(result.stdout);
    if (!evidence.ok || !evidence.boundToRevision || evidence.qualification !== "full") throw new Error(result.stdout);
    if (evidence.checks.browser.status !== "pass" || !(evidence.checks.performance.metrics.lcpMs > 0)) {
      throw new Error(result.stdout);
    }
    fs.writeFileSync(path.join(dir, "brand.tokens.css"), ":root {}\n");
    const dirty = run([".harness/audit.mjs"], dir);
    if (dirty.status !== 1 || !dirty.stderr.includes("brand.tokens.css") || !dirty.stderr.includes("not a revision pass")) {
      throw new Error(`dirty tree was accepted\n${dirty.stderr}`);
    }
    const dirtyEvidence = JSON.parse(dirty.stdout);
    if (dirtyEvidence.ok || dirtyEvidence.boundToRevision) throw new Error(dirty.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a change outside the project does not dirty its revision", { timeout: 180000 }, () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "harness-siblings-"));
  const dir = path.join(parent, "field-notes");
  try {
    fs.cpSync(path.join(repo, "consumers", "field-notes"), dir, { recursive: true });
    git(["init"], parent);
    git(["add", "-A"], parent);
    const committed = git(["commit", "-m", "pin"], parent);
    if (committed.status !== 0) throw new Error(committed.stderr);
    fs.writeFileSync(path.join(parent, "other.txt"), "outside\n");
    const clean = run([".harness/audit.mjs"], dir);
    if (clean.status !== 0) throw new Error(`sibling change failed this project\n${clean.stderr}\n${clean.stdout}`);
    fs.writeFileSync(path.join(dir, "brand.tokens.css"), ":root {}\n");
    const dirty = run([".harness/audit.mjs"], dir);
    if (dirty.status !== 1 || !dirty.stderr.includes("not a revision pass")) {
      throw new Error(`a local change was ignored\n${dirty.stderr}`);
    }
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test("a success log does not hide a committed defect", { timeout: 180000 }, () => {
  const dir = copyProject("kiln");
  try {
    fs.writeFileSync(path.join(dir, "audit-evidence.json"), `${JSON.stringify({ ok: true })}\n`);
    fs.writeFileSync(path.join(dir, "brand.tokens.css"), ":root {}\n");
    git(["add", "-A"], dir);
    git(["commit", "-m", "defect"], dir);
    const failed = run([".harness/audit.mjs"], dir);
    if (failed.status !== 1 || !failed.stderr.includes("brand.tokens.css")) {
      throw new Error(`audit trusted the success log\nstatus=${failed.status}\n${failed.stderr}`);
    }
    const evidence = JSON.parse(failed.stdout);
    if (evidence.ok || !evidence.boundToRevision) throw new Error(failed.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
