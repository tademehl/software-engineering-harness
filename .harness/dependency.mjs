import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { safeJoin } from "./check.mjs";

const DECLARED = ["dependencies", "devDependencies", "optionalDependencies"];
const OTHER_LOCKS = ["yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb"];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function dependencyCheck(root) {
  const resolved = path.resolve(root);
  const pkgPath = path.join(resolved, "package.json");
  if (!fs.existsSync(pkgPath)) return { ok: true, status: "not-applicable", lines: [] };
  const lines = [];
  const lockPath = path.join(resolved, "package-lock.json");
  for (const name of OTHER_LOCKS) {
    if (fs.existsSync(path.join(resolved, name)) && !fs.existsSync(lockPath)) {
      lines.push(`dependency: unsupported lockfile ${name}`);
    }
  }
  if (!fs.existsSync(lockPath)) {
    lines.push("dependency: missing package-lock.json");
    return { ok: false, status: "fail", lines };
  }
  let pkg;
  let lock;
  try {
    pkg = readJson(pkgPath);
    lock = readJson(lockPath);
  } catch {
    return { ok: false, status: "fail", lines: ["dependency: package.json or package-lock.json is not valid JSON"] };
  }
  if (lock.lockfileVersion !== 2 && lock.lockfileVersion !== 3) {
    lines.push("dependency: lockfileVersion must be 2 or 3");
  }
  const packages = lock.packages;
  if (!packages || typeof packages !== "object" || Array.isArray(packages)) {
    lines.push("dependency: lockfile is missing packages");
    return { ok: false, status: "fail", lines };
  }
  for (const field of DECLARED) {
    for (const name of Object.keys(pkg[field] ?? {})) {
      if (!packages[`node_modules/${name}`]) lines.push(`dependency: ${name} is missing from the lockfile`);
    }
  }
  for (const [key, entry] of Object.entries(packages)) {
    if (key === "") continue;
    if (!entry || typeof entry !== "object") {
      lines.push(`dependency: ${key} is not a package record`);
      continue;
    }
    if (entry.link === true) {
      if (typeof entry.resolved !== "string" || !safeJoin(resolved, entry.resolved)) {
        lines.push(`dependency: ${key} link escapes the project`);
      }
      continue;
    }
    if (typeof entry.integrity !== "string" || !entry.integrity.startsWith("sha512-")) {
      lines.push(`dependency: ${key} has no sha512 integrity`);
    }
    if (entry.resolved !== undefined && !String(entry.resolved).startsWith("https://")) {
      lines.push(`dependency: ${key} is not resolved from https`);
    }
  }
  return { ok: lines.length === 0, status: lines.length === 0 ? "pass" : "fail", lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  try {
    const result = dependencyCheck(root);
    if (!result.ok) {
      for (const line of result.lines) console.error(line);
      process.exit(1);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
