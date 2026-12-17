import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check } from "./check.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function run(args, cwd, input) {
  return spawnSync(node, args, {
    cwd,
    input,
    encoding: "utf8",
  });
}

function read(rel) {
  return fs.readFileSync(path.join(repo, rel));
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

test("the clean repository and both consumers pass", () => {
  for (const rel of [".", "consumers/field-notes", "consumers/kiln"]) {
    const result = run([".harness/check.mjs"], path.join(repo, rel));
    if (result.status !== 0) {
      throw new Error(`${rel} failed\n${result.stderr}`);
    }
  }
});

test("the adopted copies match the harness source and the lock", () => {
  for (const rel of [".", "consumers/field-notes", "consumers/kiln"]) {
    const root = path.join(repo, rel);
    const lock = JSON.parse(fs.readFileSync(path.join(root, "harness.lock"), "utf8"));
    if (lock.version !== fs.readFileSync(path.join(repo, "VERSION"), "utf8").trim()) {
      throw new Error(`${rel} is not pinned to VERSION`);
    }
    for (const name of ["check.mjs", "hook.mjs"]) {
      const adopted = path.join(root, ".harness", name);
      if (!read(path.join("harness", name)).equals(fs.readFileSync(adopted))) {
        throw new Error(`${rel} .harness/${name} drifted from harness/${name}`);
      }
      if (lock.files[`.harness/${name}`] !== sha256(adopted)) {
        throw new Error(`${rel} lock does not pin .harness/${name}`);
      }
    }
  }
});

test("a token file outside design fails, and an exception allows it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-defect-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "src", "tokens.css"), ":root { --color-ink: #111111; }\n");
    const failed = run([path.join(dir, ".harness", "check.mjs")], dir);
    if (failed.status !== 1 || !failed.stderr.includes("token file outside design/: src/tokens.css")) {
      throw new Error(`defect was not detected\nstatus=${failed.status}\n${failed.stderr}`);
    }
    fs.mkdirSync(path.join(dir, "design"));
    fs.writeFileSync(
      path.join(dir, "design", "exceptions.json"),
      `${JSON.stringify({ allow: [{ path: "src/tokens.css", id: "legacy-shell" }] }, null, 2)}\n`,
    );
    const allowed = run([path.join(dir, ".harness", "check.mjs")], dir);
    if (allowed.status !== 0) throw new Error(allowed.stderr);
    fs.writeFileSync(path.join(dir, "design", "exceptions.json"), `${JSON.stringify({ allow: [] }, null, 2)}\n`);
    fs.renameSync(path.join(dir, "src", "tokens.css"), path.join(dir, "design", "tokens.css"));
    const clean = run([path.join(dir, ".harness", "check.mjs")], dir);
    if (clean.status !== 0) throw new Error(clean.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a nested project keeps its own design slot", () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "harness-parent-"));
  const child = path.join(parent, "child");
  try {
    fs.mkdirSync(child);
    run([path.join(repo, "harness", "adopt.mjs"), parent], repo);
    run([path.join(repo, "harness", "adopt.mjs"), child], repo);
    fs.mkdirSync(path.join(child, "design"));
    fs.writeFileSync(path.join(child, "design", "tokens.css"), ":root { --color-paper: #f4f1ea; }\n");
    if (check(parent).ok !== true) throw new Error("parent treated the child design as its own");
    fs.renameSync(path.join(child, "design", "tokens.css"), path.join(child, "tokens.css"));
    if (check(parent).ok !== true) throw new Error("parent scanned the child project");
    const childResult = check(child);
    if (childResult.ok || !childResult.lines.some((line) => line.includes("tokens.css"))) {
      throw new Error(`child boundary missed the token\n${childResult.lines.join("\n")}`);
    }
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test("the second consumer is a separate design slot", () => {
  const consumer = path.join(repo, "consumers", "field-notes");
  const tokens = fs.readFileSync(path.join(consumer, "design", "tokens.css"), "utf8");
  const kiln = fs.readFileSync(path.join(repo, "consumers", "kiln", "design", "tokens.css"), "utf8");
  if (!tokens.includes("--color-ink") || !tokens.includes("--color-paper")) {
    throw new Error("field-notes design slot has no local tokens");
  }
  if (!kiln.includes("--log-ink") || kiln.includes("--color-ink") || kiln.includes("--color-paper")) {
    throw new Error("kiln design slot is not independent of field-notes");
  }
  const rootTokens = path.join(repo, "design", "tokens.css");
  if (fs.existsSync(rootTokens)) throw new Error("the harness project design slot must not carry the sample look");
  for (const file of fs.readdirSync(consumer, { recursive: true })) {
    const full = path.join(consumer, file);
    if (!fs.statSync(full).isFile()) continue;
    const ext = path.extname(full);
    if ([".png", ".jpg", ".svg", ".woff", ".woff2", ".sql", ".env"].includes(ext)) {
      throw new Error(`unexpected asset in field-notes: ${file}`);
    }
  }
});

test("a tampered pin fails before the tree is trusted", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-pin-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    fs.appendFileSync(path.join(dir, ".harness", "check.mjs"), "\n");
    const result = check(dir);
    if (result.ok || !result.lines.some((line) => line.includes("pin mismatch"))) {
      throw new Error(`pin drift was not detected\n${result.lines.join("\n")}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("remove leaves the design slot and drops the pin", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-remove-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    fs.mkdirSync(path.join(dir, "design", "components"), { recursive: true });
    fs.writeFileSync(path.join(dir, "design", "tokens.css"), ":root {}\n");
    const removed = run([path.join(repo, "harness", "remove.mjs"), dir], repo);
    if (removed.status !== 0) throw new Error(removed.stderr);
    if (!fs.existsSync(path.join(dir, "design", "tokens.css"))) throw new Error("remove deleted design/");
    for (const rel of ["harness.lock", ".harness/check.mjs", ".cursor/hooks.json"]) {
      if (fs.existsSync(path.join(dir, rel))) throw new Error(`remove left ${rel}`);
    }
    const after = run([path.join(repo, "harness", "check.mjs"), dir], repo);
    if (after.status !== 1 || !after.stderr.includes("missing harness.lock")) {
      throw new Error(after.stderr);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the stop hook asks for a fix only when the check fails", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-hook-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    const passed = run([".harness/hook.mjs"], dir, JSON.stringify({ status: "completed" }));
    if (passed.stdout.trim() !== "{}") throw new Error(passed.stdout);
    fs.writeFileSync(path.join(dir, "brand.tokens.css"), ":root {}\n");
    const failed = run([".harness/hook.mjs"], dir, JSON.stringify({ status: "completed" }));
    const body = JSON.parse(failed.stdout);
    if (!body.followup_message || !body.followup_message.includes("brand.tokens.css")) {
      throw new Error(failed.stdout);
    }
    const aborted = run([".harness/hook.mjs"], dir, JSON.stringify({ status: "aborted" }));
    if (aborted.stdout.trim() !== "{}") throw new Error(aborted.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
