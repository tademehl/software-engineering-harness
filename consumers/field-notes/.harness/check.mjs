import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HARNESS_NAME = "software-engineering-harness";
const PINNED = [".harness/check.mjs", ".harness/hook.mjs"];
const SKIP_DIRECTORIES = new Set([".git", "node_modules", ".harness"]);

export function isTokenFile(name) {
  return (
    name === "tokens.css" ||
    name === "tokens.json" ||
    name.endsWith(".tokens.css") ||
    name.endsWith(".tokens.json")
  );
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function readAllow(root) {
  const file = path.join(root, "design", "exceptions.json");
  if (!fs.existsSync(file)) return new Set();
  const data = readJson(file);
  if (!data || !Array.isArray(data.allow)) {
    throw new Error("design/exceptions.json must be an object with an allow array");
  }
  const allow = new Set();
  for (const entry of data.allow) {
    if (!entry || typeof entry.path !== "string" || typeof entry.id !== "string" || entry.id === "") {
      throw new Error("each exception needs a path and an id");
    }
    if (path.isAbsolute(entry.path) || entry.path.split(/[/\\]/).includes("..")) {
      throw new Error(`exception path escapes the project: ${entry.path}`);
    }
    allow.add(entry.path.split(/[/\\]/).join("/"));
  }
  return allow;
}

function pinErrors(root, lock) {
  const files = lock.files;
  if (!files || typeof files !== "object") return ["harness.lock is missing file hashes"];
  const errors = [];
  for (const rel of PINNED) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) {
      errors.push(`pin missing: ${rel}`);
      continue;
    }
    if (files[rel] !== sha256(full)) errors.push(`pin mismatch: ${rel}`);
  }
  return errors;
}

export function findTokenViolations(root) {
  const allow = readAllow(root);
  const violations = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (ent.isDirectory()) {
        if (ent.name === ".git" || SKIP_DIRECTORIES.has(ent.name)) continue;
        if (fs.existsSync(path.join(full, "harness.lock"))) continue;
        walk(full);
        continue;
      }
      if (!ent.isFile() || !isTokenFile(ent.name)) continue;
      if (rel.startsWith("design/")) continue;
      if (allow.has(rel)) continue;
      violations.push(rel);
    }
  };
  walk(root);
  return violations.sort();
}

export function check(root) {
  const resolved = path.resolve(root);
  const lockPath = path.join(resolved, "harness.lock");
  if (!fs.existsSync(lockPath)) {
    return { ok: false, lines: ["missing harness.lock"] };
  }
  const lock = readJson(lockPath);
  if (lock.name !== HARNESS_NAME || typeof lock.version !== "string") {
    return { ok: false, lines: ["harness.lock must name software-engineering-harness and a version"] };
  }
  const lines = [
    ...pinErrors(resolved, lock),
    ...findTokenViolations(resolved).map((rel) => `token file outside design/: ${rel}`),
  ];
  return { ok: lines.length === 0, lines, version: lock.version };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  try {
    const result = check(root);
    if (!result.ok) {
      for (const line of result.lines) console.error(line);
      process.exit(1);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
