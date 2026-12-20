import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CHECK_NAMES, baselineRevision, changedBaseline, ciCheck, qualifyIntegration, reportCheck, verifiedFacts, writeReport } from "./report.mjs";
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
  if (cloud !== cloudTemplate || !cloud.includes("cloud-entry: software-engineering-harness@0.11.1")) {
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

test("a merged revision keeps the source branch, baseline, pull request, and visual fact", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-merge-"));
  const saved = {
    GITHUB_REPOSITORY: process.env.GITHUB_REPOSITORY,
    GITHUB_REF: process.env.GITHUB_REF,
    GITHUB_REF_TYPE: process.env.GITHUB_REF_TYPE,
    GITHUB_REF_NAME: process.env.GITHUB_REF_NAME,
    GITHUB_HEAD_REF: process.env.GITHUB_HEAD_REF,
    GITHUB_BASE_REF: process.env.GITHUB_BASE_REF,
  };
  const git = (args, cwd = dir) => {
    const result = spawnSync("git", ["-c", "user.email=harness@example.com", "-c", "user.name=harness", ...args], {
      cwd,
      encoding: "utf8",
    });
    if (result.status !== 0) throw new Error(`${args.join(" ")}\n${result.stderr || result.stdout}`);
    return result.stdout.trim();
  };
  const restore = () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  try {
    git(["init", "-b", "main"]);
    git(["remote", "add", "origin", "https://github.com/tademehl/software-engineering-harness.git"]);
    fs.writeFileSync(path.join(dir, "README.md"), "main\n");
    git(["add", "README.md"]);
    git(["commit", "-m", "main1"]);
    const main1 = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(dir, "notes.txt"), "later\n");
    git(["add", "notes.txt"]);
    git(["commit", "-m", "main2"]);
    const main2 = git(["rev-parse", "HEAD"]);
    git(["update-ref", "refs/remotes/origin/main", main2]);
    git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
    git(["checkout", "-b", "evidence", main1]);
    fs.mkdirSync(path.join(dir, "design"));
    fs.writeFileSync(path.join(dir, "design", "baseline.png"), "png");
    process.env.GITHUB_REPOSITORY = "tademehl/software-engineering-harness";
    process.env.GITHUB_REF = "refs/pull/2/merge";
    process.env.GITHUB_REF_TYPE = "branch";
    process.env.GITHUB_REF_NAME = "wrong";
    process.env.GITHUB_HEAD_REF = "wrong-head";
    delete process.env.GITHUB_BASE_REF;
    writeReport(dir);
    git(["add", "-A"]);
    git(["commit", "-m", "evidence"]);
    const feature = git(["rev-parse", "HEAD"]);
    const developed = verifiedFacts(dir);
    if (developed.branch !== "evidence" || developed.baseline !== main1) throw new Error(JSON.stringify(developed));
    if (developed.pr !== "https://github.com/tademehl/software-engineering-harness/pull/2") throw new Error(developed.pr);
    if (developed.visual.previous !== null || developed.visual.changed !== false) throw new Error(JSON.stringify(developed.visual));
    const developedCheck = reportCheck(dir);
    if (!developedCheck.ok) throw new Error(developedCheck.lines.join("\n"));
    const savedIntegration = process.env.HARNESS_ON_INTEGRATION;
    delete process.env.HARNESS_ON_INTEGRATION;
    const unseen = await ciCheck(dir);
    if (savedIntegration === undefined) delete process.env.HARNESS_ON_INTEGRATION;
    else process.env.HARNESS_ON_INTEGRATION = savedIntegration;
    if (unseen.ok || unseen.status !== "fail" || !unseen.lines.some((line) => line.includes("no completed run"))) {
      throw new Error(unseen.lines.join("\n"));
    }
    const integrated = qualifyIntegration(dir, (merged) => {
      const revision = git(["rev-parse", "HEAD"], merged);
      const parents = git(["rev-list", "--parents", "-n", "1", "HEAD"], merged).split(/\s+/).slice(1);
      if (revision === feature || parents[0] !== main2 || parents[1] !== feature) {
        throw new Error(`merge revision ${revision} parents ${parents.join(" ")}`);
      }
      const facts = verifiedFacts(merged);
      if (facts.branch !== "evidence" || facts.baseline !== main1 || facts.pr !== developed.pr) {
        throw new Error(JSON.stringify(facts));
      }
      if (facts.visual.previous !== null) throw new Error(JSON.stringify(facts.visual));
      const checked = reportCheck(merged);
      if (!checked.ok) throw new Error(checked.lines.join("\n"));
      if (baselineRevision(merged) === revision) throw new Error("baseline followed the merge revision");
      return 0;
    });
    if (integrated !== 0) throw new Error(`integration status ${integrated}`);
    git(["checkout", "main"]);
    git(["merge", "--no-ff", "evidence", "-m", "Merge pull request #2 from tademehl/evidence\n\nReject checks that pass without evidence"]);
    const merge = git(["rev-parse", "HEAD"]);
    git(["update-ref", "refs/remotes/origin/main", merge]);
    git(["checkout", "--detach", merge]);
    process.env.GITHUB_REF = "refs/heads/main";
    process.env.GITHUB_REF_TYPE = "branch";
    process.env.GITHUB_REF_NAME = "main";
    delete process.env.GITHUB_HEAD_REF;
    const naive = git(["merge-base", "HEAD", "origin/main"]);
    if (naive !== merge) throw new Error(`fixture did not reproduce the main checkout: ${naive}`);
    const landed = verifiedFacts(dir);
    if (landed.branch !== "evidence" || landed.baseline !== main1 || landed.pr !== developed.pr) {
      throw new Error(JSON.stringify(landed));
    }
    if (landed.visual.previous !== null || landed.visual.changed !== false) throw new Error(JSON.stringify(landed.visual));
    const landedCheck = reportCheck(dir);
    if (!landedCheck.ok) throw new Error(landedCheck.lines.join("\n"));
    git(["checkout", "evidence"]);
    const contained = verifiedFacts(dir);
    if (contained.branch !== "evidence" || contained.baseline !== main1 || contained.pr !== developed.pr) {
      throw new Error(JSON.stringify(contained));
    }
    if (contained.visual.previous !== null) throw new Error(JSON.stringify(contained.visual));
    const shallow = fs.mkdtempSync(path.join(os.tmpdir(), "harness-shallow-"));
    try {
      git(["checkout", "main"]);
      const cloned = spawnSync("git", ["clone", "--depth", "1", dir, shallow], { encoding: "utf8" });
      if (cloned.status !== 0) throw new Error(cloned.stderr || cloned.stdout);
      spawnSync("git", ["remote", "set-url", "origin", dir], { cwd: shallow, encoding: "utf8" });
      const shallowFacts = verifiedFacts(shallow);
      if (shallowFacts.branch !== "evidence" || shallowFacts.baseline !== main1 || shallowFacts.pr !== developed.pr) {
        throw new Error(`shallow clone lost merge identity\n${JSON.stringify(shallowFacts)}`);
      }
      const shallowCheck = reportCheck(shallow);
      if (!shallowCheck.ok) throw new Error(shallowCheck.lines.join("\n"));
    } finally {
      fs.rmSync(shallow, { recursive: true, force: true });
    }
  } finally {
    restore();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
