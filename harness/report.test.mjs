import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CHECK_NAMES, changedBaseline, reportCheck, writeReport } from "./report.mjs";
import { checkNames } from "./run.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

test("a changed baseline is not a pair of screenshot files", () => {
  const fact = changedBaseline();
  if (fact.before || fact.after || fact.previous !== "design/baseline.png" || fact.changed !== true) {
    throw new Error(JSON.stringify(fact));
  }
});

test("the instruction files match and name every check", () => {
  const agents = fs.readFileSync(path.join(repo, "AGENTS.md"), "utf8");
  const template = fs.readFileSync(path.join(repo, "harness", "agents.md"), "utf8");
  if (agents !== template) throw new Error("AGENTS.md drifted from harness/agents.md");
  const cloud = fs.readFileSync(path.join(repo, ".cursor", "CLOUD.md"), "utf8");
  const cloudTemplate = fs.readFileSync(path.join(repo, "harness", "cloud.md"), "utf8");
  if (cloud !== cloudTemplate || !cloud.includes("cloud-entry: software-engineering-harness@0.11.0")) {
    throw new Error(".cursor/CLOUD.md drifted from harness/cloud.md");
  }
  if (checkNames().join() !== CHECK_NAMES.join()) throw new Error(`checks drifted: ${checkNames().join()}`);
});

test("the report keeps judgment and rejects a count", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-report-"));
  try {
    writeReport(dir);
    const file = path.join(dir, "engineering-report.md");
    const custom = fs.readFileSync(file, "utf8").replace("objective:", "objective: keep this sentence");
    fs.writeFileSync(file, custom);
    writeReport(dir);
    const kept = fs.readFileSync(file, "utf8");
    if (!kept.includes("objective: keep this sentence")) throw new Error("write replaced judgment");
    fs.writeFileSync(file, kept.replace("readiness:", "readiness: 4 checks passed"));
    const failed = reportCheck(dir);
    if (failed.ok || !failed.lines.includes("report: a count is hiding a result")) throw new Error(failed.lines.join("\n"));
    const before = fs.readFileSync(file, "utf8");
    const result = spawnSync(node, ["harness/adopt.mjs", dir], { cwd: repo, encoding: "utf8" });
    if (result.status !== 0) throw new Error(result.stderr);
    const after = fs.readFileSync(file, "utf8");
    if (after !== before) throw new Error("adopt replaced the engineering report");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
