import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HARNESS_NAME, HARNESS_VERSION, HOOK_COMMAND, REQUIRED_FILES } from "./manifest.mjs";

export function isTokenFile(name) {
  return (
    name === "tokens.css" ||
    name === "tokens.json" ||
    name.endsWith(".tokens.css") ||
    name.endsWith(".tokens.json")
  );
}

export function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

export function safeJoin(root, rel) {
  if (typeof rel !== "string" || rel === "" || path.isAbsolute(rel)) return null;
  if (rel.split(/[/\\]/).includes("..")) return null;
  const full = path.resolve(root, rel);
  const base = path.resolve(root);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function hooksPresent(root) {
  const file = path.join(root, ".cursor", "hooks.json");
  if (!fs.existsSync(file)) return false;
  try {
    const value = readJson(file);
    const stop = value?.hooks?.stop;
    return Array.isArray(stop) && stop.some((hook) => hook && hook.command === HOOK_COMMAND);
  } catch {
    return false;
  }
}

function rulePresent(root) {
  const file = path.join(root, ".cursor", "rules", "repeated-mistakes.mdc");
  if (!fs.existsSync(file)) return false;
  return fs.readFileSync(file, "utf8").includes(`software-engineering-harness@${HARNESS_VERSION}`);
}

export function childKind(root, dir) {
  const lockPath = path.join(dir, "harness.lock");
  let stat;
  try {
    stat = fs.lstatSync(lockPath);
  } catch {
    return "scan";
  }
  if (!stat.isFile()) return "invalid";
  let lock;
  try {
    lock = readJson(lockPath);
  } catch {
    return "invalid";
  }
  if (!lock || lock.name !== HARNESS_NAME || lock.version !== HARNESS_VERSION) return "invalid";
  if (!lock.files || typeof lock.files !== "object" || Array.isArray(lock.files)) return "invalid";
  const keys = Object.keys(lock.files);
  if (keys.length !== REQUIRED_FILES.length || REQUIRED_FILES.some((rel) => typeof lock.files[rel] !== "string")) {
    return "invalid";
  }
  if (keys.some((rel) => !REQUIRED_FILES.includes(rel))) return "invalid";
  for (const rel of REQUIRED_FILES) {
    const childFile = safeJoin(dir, rel);
    const parentFile = safeJoin(root, rel);
    if (!childFile || !parentFile || !fs.existsSync(childFile) || !fs.existsSync(parentFile)) return "invalid";
    const childHash = sha256(childFile);
    if (childHash !== lock.files[rel] || childHash !== sha256(parentFile)) return "invalid";
  }
  if (!hooksPresent(dir) || !rulePresent(dir)) return "invalid";
  return "boundary";
}

export function walkProject(root) {
  const resolved = path.resolve(root);
  const boundaries = [];
  const invalid = [];
  const files = [];
  const symlinks = [];
  const enter = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === ".git") continue;
      const full = path.join(dir, ent.name);
      const rel = path.relative(resolved, full).split(path.sep).join("/");
      if (ent.isSymbolicLink()) {
        symlinks.push(rel);
        continue;
      }
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === ".next" || ent.name === "dist" || ent.name === "build") continue;
        const kind = childKind(resolved, full);
        if (kind === "boundary") {
          boundaries.push(rel);
          continue;
        }
        if (kind === "invalid") invalid.push(`${rel}/harness.lock`);
        enter(full);
        continue;
      }
      if (ent.isFile()) files.push({ full, rel });
    }
  };
  enter(resolved);
  boundaries.sort();
  invalid.sort();
  return { boundaries, invalid, files, symlinks };
}

export function pathIgnored(root, rel) {
  const git = spawnSync("git", ["check-ignore", "-q", "--", rel], { cwd: root, encoding: "utf8" });
  if (git.status === 0) return true;
  if (git.status === 1) return false;
  const ignore = path.join(root, ".gitignore");
  if (!fs.existsSync(ignore)) return false;
  const lines = new Set(fs.readFileSync(ignore, "utf8").split(/\r?\n/).map((line) => line.trim()));
  const base = rel.split("/").pop();
  return lines.has(base) || lines.has(`${base}/`) || lines.has(`/${base}`) || lines.has(rel) || lines.has(`${rel}/`);
}

export function nodeModulesIgnored(root, rel = "node_modules") {
  return pathIgnored(root, rel);
}

function unignoredNamed(root, names) {
  const resolved = path.resolve(root);
  const found = [];
  const boundaries = new Set(walkProject(resolved).boundaries);
  const enter = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === ".git" || ent.isSymbolicLink() || !ent.isDirectory()) continue;
      const full = path.join(dir, ent.name);
      const rel = path.relative(resolved, full).split(path.sep).join("/");
      if (boundaries.has(rel)) continue;
      if (ent.name === "node_modules" || ent.name === ".next" || ent.name === "dist" || ent.name === "build") {
        if (names.has(ent.name) && !pathIgnored(resolved, rel)) found.push(rel);
        continue;
      }
      enter(full);
    }
  };
  enter(resolved);
  return found.sort();
}

export function unignoredNodeModules(root) {
  return unignoredNamed(root, new Set(["node_modules"]));
}

export function unignoredGenerated(root) {
  return unignoredNamed(root, new Set([".next", "dist", "build"]));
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
    if (!safeJoin(root, entry.path)) throw new Error(`exception path escapes the project: ${entry.path}`);
    allow.add(entry.path.split(/[/\\]/).join("/"));
  }
  return allow;
}

function pinErrors(root, lock) {
  const files = lock.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) return ["harness.lock is missing file hashes"];
  const errors = [];
  if (lock.version !== HARNESS_VERSION) errors.push(`pin version ${lock.version} is not ${HARNESS_VERSION}`);
  for (const rel of REQUIRED_FILES) {
    if (typeof files[rel] !== "string" || files[rel] === "") {
      errors.push(`pin missing: ${rel}`);
      continue;
    }
    const full = safeJoin(root, rel);
    if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      errors.push(`pin missing: ${rel}`);
      continue;
    }
    if (files[rel] !== sha256(full)) errors.push(`pin mismatch: ${rel}`);
  }
  for (const rel of Object.keys(files)) {
    if (!REQUIRED_FILES.includes(rel)) errors.push(`pin extra: ${rel}`);
  }
  return errors;
}

const VERIFICATION_ARTIFACTS = new Set(["design/before.png", "design/after.png"]);

export function verificationArtifacts(files) {
  return files.map((file) => file.rel).filter((rel) => VERIFICATION_ARTIFACTS.has(rel)).sort();
}

export function findTokenViolations(root) {
  const resolved = path.resolve(root);
  const allow = readAllow(resolved);
  const walked = walkProject(resolved);
  const violations = [];
  for (const file of walked.files) {
    if (!isTokenFile(path.basename(file.rel))) continue;
    if (file.rel.startsWith("design/")) continue;
    if (allow.has(file.rel)) continue;
    violations.push(file.rel);
  }
  return { violations: violations.sort(), walked };
}

export function check(root) {
  const resolved = path.resolve(root);
  const lockPath = path.join(resolved, "harness.lock");
  if (!fs.existsSync(lockPath) || !fs.statSync(lockPath).isFile()) {
    return { ok: false, status: "fail", lines: ["missing harness.lock"], boundaries: [] };
  }
  let lock;
  try {
    lock = readJson(lockPath);
  } catch {
    return { ok: false, status: "fail", lines: ["harness.lock is not valid JSON"], boundaries: [] };
  }
  if (!lock || lock.name !== HARNESS_NAME || typeof lock.version !== "string") {
    return {
      ok: false,
      status: "fail",
      lines: ["harness.lock must name software-engineering-harness and a version"],
      boundaries: [],
    };
  }
  let walked;
  let tokenLines = [];
  try {
    const found = findTokenViolations(resolved);
    walked = found.walked;
    tokenLines = found.violations.map((rel) => `token file outside design/: ${rel}`);
  } catch (error) {
    return { ok: false, status: "fail", lines: [error.message], boundaries: [] };
  }
  const lines = [
    ...pinErrors(resolved, lock),
    ...(hooksPresent(resolved) ? [] : ["missing harness stop hook"]),
    ...(rulePresent(resolved) ? [] : ["missing harness rule"]),
    ...walked.invalid.map((rel) => `invalid nested harness.lock: ${rel}`),
    ...walked.symlinks.map((rel) => `symlink was not scanned: ${rel}`),
    ...tokenLines,
    ...verificationArtifacts(walked.files).map((rel) => `unexpected verification artifact: ${rel}`),
  ];
  return {
    ok: lines.length === 0,
    status: lines.length === 0 ? "pass" : "fail",
    lines,
    version: lock.version,
    boundaries: walked.boundaries,
  };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const result = check(root);
  if (!result.ok) {
    for (const line of result.lines) console.error(line);
    process.exit(1);
  }
}
