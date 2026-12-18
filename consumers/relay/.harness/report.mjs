import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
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

function gitOk(args, cwd) {
  const result = git(args, cwd);
  if (result.status !== 0) return null;
  const text = result.stdout.trim();
  return text || null;
}

function headSha(root) {
  return gitOk(["rev-parse", "HEAD"], root);
}

function parentShas(root) {
  const line = gitOk(["rev-list", "--parents", "-n", "1", "HEAD"], root);
  if (!line) return [];
  return line.split(/\s+/).slice(1);
}

function defaultRef(root) {
  const symbolic = gitOk(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], root);
  if (symbolic && gitOk(["rev-parse", "--verify", "--quiet", `refs/remotes/${symbolic}`], root)) return symbolic;
  const base = process.env.GITHUB_BASE_REF;
  if (base && gitOk(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${base}`], root)) return `origin/${base}`;
  if (gitOk(["rev-parse", "--verify", "--quiet", "refs/remotes/origin/main"], root)) return "origin/main";
  return null;
}

function upstreamSha(root) {
  const ref = defaultRef(root);
  return ref ? gitOk(["rev-parse", ref], root) : null;
}

function isAncestor(root, ancestor, descendant) {
  if (!ancestor || !descendant) return false;
  if (ancestor === descendant) return true;
  return git(["merge-base", "--is-ancestor", ancestor, descendant], root).status === 0;
}

function commitMessage(root, rev = "HEAD") {
  return git(["log", "-1", "--format=%B", rev], root).stdout ?? "";
}

function parseMergeMessage(message) {
  const pull = message.match(/^Merge pull request #(\d+) from [^\s/]+\/(\S+)/m);
  if (pull) return { pull: Number(pull[1]), branch: pull[2] };
  const merged = message.match(/^Merge branch '([^']+)'/m);
  if (merged) return { pull: null, branch: merged[1] };
  const squash = message.match(/\(#(\d+)\)\s*$/m);
  if (squash) return { pull: Number(squash[1]), branch: null };
  return null;
}

function pullUrl(root, number) {
  if (!number) return null;
  const slug = process.env.GITHUB_REPOSITORY || repoSlug(root);
  if (!slug) return null;
  return `https://github.com/${slug}/pull/${number}`;
}

function pullsFor(root, sha) {
  const slug = process.env.GITHUB_REPOSITORY || repoSlug(root);
  if (!slug || !sha) return [];
  const result = spawnSync("gh", ["api", `repos/${slug}/commits/${sha}/pulls`, "--header", "Accept: application/vnd.github+json"], {
    cwd: root,
    encoding: "utf8",
    timeout: 20000,
  });
  if (result.status !== 0 || !result.stdout.trim()) return [];
  try {
    const parsed = JSON.parse(result.stdout);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function selectPull(pulls, head, introduced) {
  return (
    pulls.find((item) => introduced && item?.head?.sha === introduced) ||
    pulls.find((item) => item?.merge_commit_sha === head) ||
    pulls[0] ||
    null
  );
}

function introducingMerge(root, head, upstream) {
  const listed = git(["rev-list", "--merges", "--first-parent", upstream], root);
  if (listed.status !== 0) return null;
  for (const sha of listed.stdout.split("\n").map((item) => item.trim()).filter(Boolean)) {
    const line = gitOk(["rev-list", "--parents", "-n", "1", sha], root);
    if (!line) continue;
    const parents = line.split(/\s+/).slice(1);
    if (parents.length < 2) continue;
    if (!isAncestor(root, head, parents[1]) || isAncestor(root, head, parents[0])) continue;
    const parsed = parseMergeMessage(commitMessage(root, sha));
    return { branch: parsed?.branch ?? null, pull: parsed?.pull ?? null, base: parents[0], introduced: parents[1] };
  }
  return null;
}

function changeIdentity(root) {
  const head = headSha(root);
  const upstream = upstreamSha(root);
  const parents = parentShas(root);
  if (!head || !upstream) return null;
  if (parents.length >= 2 && (head === upstream || parents[0] === upstream)) {
    const parsed = parseMergeMessage(commitMessage(root));
    const selected = parsed?.branch ? null : selectPull(pullsFor(root, head), head, parents[1]);
    return {
      branch: parsed?.branch ?? selected?.head?.ref ?? null,
      pull: parsed?.pull ?? selected?.number ?? null,
      baseline: gitOk(["merge-base", parents[1], parents[0]], root),
    };
  }
  if (head === upstream && parents.length === 1) {
    const parsed = parseMergeMessage(commitMessage(root));
    const selected = selectPull(pullsFor(root, head), head, null);
    const branch = selected?.head?.ref ?? parsed?.branch ?? null;
    return {
      branch: branch || defaultRef(root)?.replace(/^origin\//, "") || null,
      pull: selected?.number ?? parsed?.pull ?? null,
      baseline: parents[0],
    };
  }
  if (head !== upstream && isAncestor(root, head, upstream)) {
    const found = introducingMerge(root, head, upstream);
    if (!found) return null;
    return {
      branch: found.branch,
      pull: found.pull,
      baseline: gitOk(["merge-base", head, found.base], root),
    };
  }
  return null;
}

export function branchName(root) {
  const bound = changeIdentity(root);
  if (bound) return bound.branch;
  const shown = gitOk(["branch", "--show-current"], root);
  if (shown) return shown;
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  if (process.env.GITHUB_REF_TYPE === "branch" && process.env.GITHUB_REF_NAME) return process.env.GITHUB_REF_NAME;
  return null;
}

export function baselineRevision(root) {
  const bound = changeIdentity(root);
  if (bound) return bound.baseline;
  const ref = defaultRef(root);
  if (!ref) return null;
  return gitOk(["merge-base", "HEAD", ref], root);
}

export function pullRequestUrl(root) {
  const bound = changeIdentity(root);
  if (bound) return pullUrl(root, bound.pull);
  const ref = process.env.GITHUB_REF ?? "";
  const pull = ref.match(/^refs\/pull\/(\d+)\//);
  if (pull) return pullUrl(root, pull[1]);
  if (!repoSlug(root)) return null;
  const result = spawnSync("gh", ["pr", "view", "--json", "url", "-q", ".url"], { cwd: root, encoding: "utf8", timeout: 20000 });
  if (result.status !== 0) return null;
  const url = result.stdout.trim();
  return url || null;
}

function installDependencies(root) {
  const locks = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git" || entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "package-lock.json") locks.push(dir);
    }
  };
  walk(root);
  const ordered = [...new Set(locks)].sort((a, b) => a.length - b.length);
  for (const dir of ordered) {
    const installed = spawnSync("npm", ["ci"], { cwd: dir, encoding: "utf8", timeout: 600000 });
    if (installed.status !== 0) return installed;
  }
  return { status: 0, stdout: "", stderr: "" };
}

export function integrationPlan(root) {
  if (process.env.HARNESS_ON_INTEGRATION === "1") return null;
  const top = gitOk(["rev-parse", "--show-toplevel"], root);
  if (!top || path.resolve(top) !== path.resolve(root)) return null;
  const ref = defaultRef(root);
  const head = headSha(root);
  const upstream = upstreamSha(root);
  if (!ref || !head || !upstream || head === upstream || isAncestor(root, head, upstream)) return null;
  const branch = branchName(root);
  if (!branch) return null;
  const pull = pullRequestUrl(root);
  const number = pull?.match(/\/pull\/(\d+)$/);
  const slug = process.env.GITHUB_REPOSITORY || repoSlug(root);
  const owner = slug?.split("/")[0];
  const base = ref.replace(/^origin\//, "");
  const message = number && owner
    ? `Merge pull request #${number[1]} from ${owner}/${branch}`
    : `Merge branch '${branch}' into ${base}`;
  return { ref, head, branch, message };
}

export function qualifyIntegration(root, spawnQualify) {
  const plan = integrationPlan(root);
  if (!plan) return 0;
  const dir = path.join(os.tmpdir(), `harness-integration-${process.pid}-${Date.now().toString(36)}`);
  const added = git(["worktree", "add", "--detach", dir, plan.ref], root);
  if (added.status !== 0) {
    console.error((added.stderr || added.stdout || "qualification: could not check out the default branch").trim());
    return 1;
  }
  try {
    const merged = git(
      ["-c", "user.email=harness@example.com", "-c", "user.name=harness", "merge", "--no-ff", plan.head, "-m", plan.message],
      dir,
    );
    if (merged.status !== 0) {
      console.error((merged.stderr || merged.stdout || "qualification: the merge revision could not be created").trim());
      return 1;
    }
    const installed = installDependencies(dir);
    if (installed.status !== 0) {
      console.error((installed.stderr || installed.stdout || "qualification: dependencies were not installed").trim());
      return 1;
    }
    const revision = gitOk(["rev-parse", "HEAD"], dir);
    console.log(`qualification: merge revision ${revision}`);
    const status = spawnQualify(dir);
    if (status !== 0) console.error("qualification: the merge revision failed");
    return status === 0 ? 0 : 1;
  } finally {
    git(["worktree", "remove", "--force", dir], root);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function mutations(root) {
  const file = path.join(root, "harness", "mutation.test.mjs");
  if (!fs.existsSync(file)) return [];
  return [...fs.readFileSync(file, "utf8").matchAll(/kill\(\s*"([^"]+)"/g)].map((match) => match[1]);
}

export function changedBaseline() {
  return { compared: true, changed: true, previous: "design/baseline.png" };
}

function visualFact(root) {
  const baseline = baselineRevision(root);
  if (!baseline) return { compared: false };
  const spec = gitPath(root, "design/baseline.png");
  const top = git(["rev-parse", "--show-toplevel"], root).stdout.trim();
  if (!spec) return { compared: false };
  const existed = git(["cat-file", "-e", `${baseline}:${spec}`], top).status === 0;
  if (!existed) return { compared: true, changed: false, previous: null };
  const diff = git(["diff", "--quiet", baseline, "HEAD", "--", spec], top);
  if (diff.status === 0) return { compared: true, changed: false, previous: "design/baseline.png" };
  if (diff.status === 1) return changedBaseline();
  return { compared: false };
}

export function verifiedFacts(root) {
  const resolved = path.resolve(root);
  const budgetPath = path.join(resolved, "design", "budget.json");
  return {
    branch: branchName(resolved),
    baseline: baselineRevision(resolved),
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
    const detail = `${result.error?.message || ""} ${result.stderr || ""}`.replace(/\s+/g, " ").trim().slice(0, 180);
    if (/No commit found for SHA/.test(detail)) {
      return { ok: true, status: "not-applicable", lines: [`ci: no completed run for ${sha.stdout.trim()}`] };
    }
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
