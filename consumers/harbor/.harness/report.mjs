import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CHECK_NAMES = [
  "design-slot",
  "dependency",
  "architecture",
  "typescript",
  "security",
  "browser",
  "visual",
  "performance",
  "release",
  "report",
  "ci",
];

const BEGIN = "<!-- verified:start -->";
const END = "<!-- verified:end -->";
const JUDGMENT_LABELS = [
  "objective:",
  "scope:",
  "decisions:",
  "rejected:",
  "failed attempts:",
  "unresolved:",
  "maintainability:",
  "limitations:",
  "readiness:",
];
const ENTRY_POINTS = [
  "AGENTS.md",
  "engineering-report.md",
  ".cursor/CLOUD.md",
  ".cursor/rules/repeated-mistakes.mdc",
  ".cursor/environment.json",
  ".cursor/hooks.json",
  ".github/workflows/check.yml",
  "harness.lock",
];
const LINKS = [".harness/audit.mjs", "harness/mutation.test.mjs", "design/baseline.png"];

function git(args, cwd) {
  return spawnSync("git", args, { cwd, encoding: "utf8" });
}

function repoSlug(root) {
  const remote = git(["remote", "get-url", "origin"], root);
  if (remote.status !== 0) return null;
  const match = remote.stdout.trim().match(/github\.com[:/]([^/]+)\/([^/.]+)/);
  return match ? `${match[1]}/${match[2]}` : null;
}

function gitPath(root, rel) {
  const top = git(["rev-parse", "--show-toplevel"], root);
  if (top.status !== 0) return null;
  return path.relative(top.stdout.trim(), path.resolve(root, rel)).split(path.sep).join("/");
}

export function pullRequestUrl(root) {
  const ref = process.env.GITHUB_REF ?? "";
  const pull = ref.match(/^refs\/pull\/(\d+)\//);
  if (pull && process.env.GITHUB_REPOSITORY) return `https://github.com/${process.env.GITHUB_REPOSITORY}/pull/${pull[1]}`;
  if (!repoSlug(root)) return null;
  const result = spawnSync("gh", ["pr", "view", "--json", "url", "-q", ".url"], { cwd: root, encoding: "utf8", timeout: 20000 });
  if (result.status !== 0) return null;
  const url = result.stdout.trim();
  return url || null;
}

function branchName(root) {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  if (process.env.GITHUB_REF_TYPE === "branch" && process.env.GITHUB_REF_NAME) return process.env.GITHUB_REF_NAME;
  const shown = git(["branch", "--show-current"], root);
  if (shown.status !== 0) return null;
  const name = shown.stdout.trim();
  return name || null;
}

function mutations(root) {
  const file = path.join(root, "harness", "mutation.test.mjs");
  if (!fs.existsSync(file)) return [];
  return [...fs.readFileSync(file, "utf8").matchAll(/kill\(\s*"([^"]+)"/g)].map((match) => match[1]);
}

function visualFact(root) {
  const base = git(["merge-base", "HEAD", "origin/main"], root);
  if (base.status !== 0) return { compared: false };
  const baseline = base.stdout.trim();
  const spec = gitPath(root, "design/baseline.png");
  const top = git(["rev-parse", "--show-toplevel"], root).stdout.trim();
  if (!spec) return { compared: false };
  const existed = git(["cat-file", "-e", `${baseline}:${spec}`], top).status === 0;
  if (!existed) return { compared: true, changed: false, previous: null };
  const diff = git(["diff", "--quiet", baseline, "HEAD", "--", spec], top);
  if (diff.status === 0) return { compared: true, changed: false, previous: "design/baseline.png" };
  if (diff.status === 1) return { compared: true, changed: true, before: "design/before.png", after: "design/after.png" };
  return { compared: false };
}

export function verifiedFacts(root) {
  const resolved = path.resolve(root);
  const base = git(["merge-base", "HEAD", "origin/main"], resolved);
  const budgetPath = path.join(resolved, "design", "budget.json");
  return {
    branch: branchName(resolved),
    baseline: base.status === 0 ? base.stdout.trim() : null,
    revision: "printed by node .harness/audit.mjs as revision",
    pr: pullRequestUrl(resolved),
    checks: CHECK_NAMES,
    mutations: mutations(resolved),
    visual: visualFact(resolved),
    budget: fs.existsSync(budgetPath) ? JSON.parse(fs.readFileSync(budgetPath, "utf8")) : null,
    entryPoints: ENTRY_POINTS.filter((rel) => rel === "engineering-report.md" || fs.existsSync(path.join(resolved, rel))),
    links: LINKS.filter((rel) => fs.existsSync(path.join(resolved, rel))),
  };
}

export function renderVerified(root) {
  return `${BEGIN}\n${JSON.stringify(verifiedFacts(root), null, 2)}\n${END}`;
}

function defaultJudgment() {
  return `## Judgment\n\n${JUDGMENT_LABELS.join("\n")}\n`;
}

export function writeReport(root) {
  const resolved = path.resolve(root);
  const file = path.join(resolved, "engineering-report.md");
  let judgment = defaultJudgment();
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, "utf8");
    const at = text.indexOf("\n## Judgment\n");
    if (at >= 0) judgment = text.slice(at + 1);
  }
  if (!judgment.endsWith("\n")) judgment += "\n";
  fs.writeFileSync(file, `# Engineering report\n\n## Verified\n\n${renderVerified(resolved)}\n\n${judgment}`);
}

function hidesCount(text) {
  return /\b\d+\s+of\s+\d+\b/.test(text) || /\b\d+\s+(checks|tests|failures)\s+(passed|failed)\b/i.test(text);
}

export function reportCheck(root) {
  const resolved = path.resolve(root);
  const file = path.join(resolved, "engineering-report.md");
  if (!fs.existsSync(file)) return { ok: false, status: "fail", lines: ["report: missing engineering-report.md"] };
  const text = fs.readFileSync(file, "utf8");
  const lines = [];
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (start < 0 || end < start) lines.push("report: verified section is missing");
  else if (text.slice(start, end + END.length) !== renderVerified(resolved)) {
    let committed = null;
    try {
      committed = JSON.parse(text.slice(start + BEGIN.length, end));
    } catch {
      committed = null;
    }
    const live = verifiedFacts(resolved);
    const keys = committed
      ? [...new Set([...Object.keys(committed), ...Object.keys(live)])].filter(
          (key) => JSON.stringify(committed[key]) !== JSON.stringify(live[key]),
        )
      : [];
    lines.push(keys.length === 0 ? "report: verified section does not match git" : `report: verified section does not match git: ${keys.join(", ")}`);
  }
  const judgmentAt = text.indexOf("\n## Judgment\n");
  if (judgmentAt < 0) lines.push("report: judgment section is missing");
  else {
    const judgment = text.slice(judgmentAt);
    for (const label of JUDGMENT_LABELS) {
      if (!judgment.includes(`\n${label}`)) lines.push(`report: judgment is missing ${label.slice(0, -1)}`);
    }
  }
  if (hidesCount(text)) lines.push("report: a count is hiding a result");
  const visual = verifiedFacts(resolved).visual;
  if (visual.changed) {
    for (const rel of [visual.before, visual.after]) {
      if (!fs.existsSync(path.join(resolved, rel))) lines.push(`report: missing ${rel}`);
    }
  }
  return { ok: lines.length === 0, status: lines.length === 0 ? "pass" : "fail", lines };
}

export function ciCheck(root) {
  const resolved = path.resolve(root);
  const slug = repoSlug(resolved);
  if (!slug) return { ok: true, status: "not-applicable", lines: ["ci: no remote"] };
  const sha = git(["rev-parse", "HEAD"], resolved);
  if (sha.status !== 0) return { ok: false, status: "fail", lines: ["ci: no revision"] };
  const result = spawnSync("gh", ["api", `repos/${slug}/commits/${sha.stdout.trim()}/check-runs`, "--jq", ".check_runs[] | [.name, .status, .conclusion] | @tsv"], {
    cwd: resolved,
    encoding: "utf8",
    timeout: 20000,
  });
  if (result.status !== 0) {
    const detail = `${result.error?.message || ""} ${result.stderr || ""}`.replace(/\s+/g, " ").trim().slice(0, 140);
    return { ok: false, status: "fail", lines: [`ci: gh did not return a result${detail ? `: ${detail}` : ""}`] };
  }
  const runs = result.stdout.split("\n").filter(Boolean).map((line) => {
    const [name, status, conclusion] = line.split("\t");
    return { name, status, conclusion };
  });
  const completed = runs.filter((run) => run.status === "completed");
  if (completed.length === 0) return { ok: true, status: "not-applicable", lines: [`ci: no completed run for ${sha.stdout.trim()}`] };
  const lines = completed.map((run) => `ci: ${run.name} ${run.conclusion}`);
  const failed = completed.filter((run) => run.conclusion !== "success");
  if (failed.length > 0) return { ok: false, status: "fail", lines };
  return { ok: true, status: "pass", lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const write = process.argv.includes("--write");
  const args = process.argv.slice(2).filter((arg) => arg !== "--write");
  const root = args[0] ? path.resolve(args[0]) : process.cwd();
  if (write) {
    writeReport(root);
  } else {
    const result = reportCheck(root);
    if (!result.ok) {
      for (const line of result.lines) console.error(line);
      process.exit(1);
    }
  }
}
