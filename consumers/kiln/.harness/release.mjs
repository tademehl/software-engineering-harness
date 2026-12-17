import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

function fingerprint(dir) {
  const lines = [];
  const walk = (current) => {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      const full = path.join(current, ent.name);
      const rel = path.relative(dir, full).split(path.sep).join("/");
      if (ent.isDirectory()) {
        walk(full);
        continue;
      }
      lines.push(`${rel}\0${fs.readFileSync(full).toString("base64")}`);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return crypto.createHash("sha256").update(lines.join("\n")).digest("hex");
}

function scriptFile(root, rel, stepId, role) {
  if (typeof rel !== "string" || rel === "") return `release: ${stepId} is missing ${role}`;
  if (path.isAbsolute(rel) || rel.split(/[/\\]/).includes("..") || !rel.startsWith("release/") || !rel.endsWith(".mjs")) {
    return `release: ${stepId} ${role} must be a release/*.mjs file`;
  }
  const full = path.resolve(root, rel);
  const releaseDir = path.join(root, "release") + path.sep;
  if (!full.startsWith(releaseDir) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    return `release: ${stepId} ${role} is missing`;
  }
  return full;
}

function runScript(script, state) {
  return spawnSync(process.execPath, [script, state], { timeout: 5000, encoding: "utf8" });
}

export function releaseCheck(root) {
  const resolved = path.resolve(root);
  const planPath = path.join(resolved, "release", "plan.json");
  if (!fs.existsSync(planPath)) return { ok: true, lines: [] };
  const plan = JSON.parse(fs.readFileSync(planPath, "utf8"));
  if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) {
    return { ok: false, lines: ["release: plan has no steps"] };
  }
  const lines = [];
  const steps = [];
  for (const step of plan.steps) {
    const id = step && typeof step.id === "string" && step.id !== "" ? step.id : "(unnamed)";
    const apply = scriptFile(resolved, step?.apply, id, "apply");
    const rollback = scriptFile(resolved, step?.rollback, id, "rollback");
    if (typeof apply !== "string" || apply.startsWith("release:")) lines.push(apply);
    if (typeof rollback !== "string" || rollback.startsWith("release:")) lines.push(rollback);
    if (typeof apply === "string" && apply === rollback) lines.push(`release: ${id} uses one script for apply and rollback`);
    if (typeof apply === "string" && !apply.startsWith("release:") && typeof rollback === "string" && !rollback.startsWith("release:") && apply !== rollback) {
      steps.push({ id, apply, rollback });
    }
  }
  if (lines.length > 0) return { ok: false, lines };

  const state = fs.mkdtempSync(path.join(os.tmpdir(), "harness-release-"));
  try {
    const before = fingerprint(state);
    for (const step of steps) {
      const applied = runScript(step.apply, state);
      if (applied.status !== 0) lines.push(`release: apply failed for ${step.id}`);
    }
    for (const step of [...steps].reverse()) {
      const restored = runScript(step.rollback, state);
      if (restored.status !== 0) lines.push(`release: rollback failed for ${step.id}`);
    }
    if (fingerprint(state) !== before) lines.push("release: rollback did not restore the previous state");
  } finally {
    fs.rmSync(state, { recursive: true, force: true });
  }
  return { ok: lines.length === 0, lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  try {
    const result = releaseCheck(root);
    if (!result.ok) {
      for (const line of result.lines) console.error(line);
      process.exit(1);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
