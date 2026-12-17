import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeSurfaces } from "./surface.mjs";

function stamp(dir, summarizeModules) {
  const lines = [];
  const walk = (current, underModules) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ent.name === ".git" || ent.isSymbolicLink()) continue;
      const full = path.join(current, ent.name);
      const rel = path.relative(dir, full).split(path.sep).join("/");
      if (ent.isDirectory()) {
        walk(full, underModules || (summarizeModules && ent.name === "node_modules"));
        continue;
      }
      if (!ent.isFile()) continue;
      if (underModules) {
        const stat = fs.statSync(full);
        lines.push(`${rel}\0${stat.size}\0${stat.mtimeMs}`);
      } else {
        lines.push(`${rel}\0${fs.readFileSync(full).toString("base64")}`);
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir, false);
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
  return spawnSync(process.execPath, [script, state], {
    cwd: state,
    timeout: 5000,
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "" },
  });
}

export function releaseCheck(root) {
  const resolved = path.resolve(root);
  const planPath = path.join(resolved, "release", "plan.json");
  if (!fs.existsSync(planPath)) return { ok: false, status: "fail", lines: ["release: missing release/plan.json"] };
  let plan;
  try {
    plan = JSON.parse(fs.readFileSync(planPath, "utf8"));
  } catch {
    return { ok: false, status: "fail", lines: ["release: plan.json is not valid JSON"] };
  }
  if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) {
    return { ok: false, status: "fail", lines: ["release: plan has no steps"] };
  }
  const lines = [];
  const steps = [];
  for (const step of plan.steps) {
    const id = step && typeof step.id === "string" && step.id !== "" ? step.id : "(unnamed)";
    const apply = scriptFile(resolved, step?.apply, id, "apply");
    const rollback = scriptFile(resolved, step?.rollback, id, "rollback");
    const verify = scriptFile(resolved, step?.verify, id, "verify");
    for (const value of [apply, rollback, verify]) {
      if (typeof value !== "string" || value.startsWith("release:")) lines.push(value);
    }
    const ready = [apply, rollback, verify].every((value) => typeof value === "string" && !value.startsWith("release:"));
    if (!ready) continue;
    if (new Set([apply, rollback, verify]).size !== 3) {
      lines.push(`release: ${id} reuses a script for apply, rollback, or verify`);
      continue;
    }
    steps.push({ id, apply, rollback, verify });
  }
  if (lines.length > 0) return { ok: false, status: "fail", lines };

  closeSurfaces();
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "harness-release-"));
  try {
    const projectBefore = stamp(resolved, true);
    const stateBefore = stamp(state, false);
    let stateNow = stateBefore;
    for (const step of steps) {
      if (runScript(step.verify, state).status === 0) lines.push(`release: ${step.id} verify passed before apply`);
      const applied = runScript(step.apply, state);
      if (applied.status !== 0) lines.push(`release: apply failed for ${step.id}`);
      const stateNext = stamp(state, false);
      if (stateNext === stateNow) lines.push(`release: apply did not change isolated state for ${step.id}`);
      if (stamp(resolved, true) !== projectBefore) lines.push(`release: ${step.id} changed the project instead of the isolated state`);
      if (runScript(step.verify, state).status !== 0) lines.push(`release: staging verification failed for ${step.id}`);
      stateNow = stateNext;
    }
    for (const step of [...steps].reverse()) {
      const restored = runScript(step.rollback, state);
      if (restored.status !== 0) lines.push(`release: rollback failed for ${step.id}`);
    }
    if (stamp(state, false) !== stateBefore) lines.push("release: rollback did not restore the previous state");
    if (stamp(resolved, true) !== projectBefore) lines.push("release: rollback left project changes in place");
    for (const step of steps) {
      if (runScript(step.verify, state).status === 0) lines.push(`release: ${step.id} verify still passed after rollback`);
    }
  } finally {
    fs.rmSync(state, { recursive: true, force: true });
  }
  return { ok: lines.length === 0, status: lines.length === 0 ? "pass" : "fail", lines };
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
