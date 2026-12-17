import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HARNESS_VERSION } from "./manifest.mjs";
import { runChecks } from "./run.mjs";

function gitOut(args, cwd) {
  return spawnSync("git", args, { cwd, encoding: "utf8" });
}

function revision(root) {
  const sha = gitOut(["rev-parse", "HEAD"], root);
  const status = gitOut(["status", "--porcelain", "-uall", "--", "."], root);
  if (sha.status !== 0 || status.status !== 0) return { sha: null, dirty: true };
  return { sha: sha.stdout.trim(), dirty: status.stdout.length > 0 };
}

export function treeStatus(root) {
  const top = gitOut(["rev-parse", "--show-toplevel"], root);
  if (top.status !== 0) return { ok: false, lines: [] };
  const status = gitOut(["status", "--porcelain", "-uall"], top.stdout.trim());
  if (status.status !== 0) return { ok: false, lines: [] };
  return { ok: true, lines: status.stdout.split("\n").filter(Boolean) };
}

export function unexpectedLines(before, after) {
  const prior = new Set(before);
  return after.filter((line) => !prior.has(line));
}

export async function audit(root) {
  const resolved = path.resolve(root);
  const rev = revision(resolved);
  const before = treeStatus(resolved);
  const result = await runChecks(resolved);
  const after = treeStatus(resolved);
  const boundToRevision = Boolean(rev.sha) && !rev.dirty;
  const lines = [...result.lines];
  const changed = [];
  if (!rev.sha) lines.push("audit: tree is not a git revision");
  else if (rev.dirty) lines.push("audit: working tree is dirty; this is not a revision pass");
  if (!before.ok || !after.ok) {
    lines.push("audit: git status failed");
    changed.push("audit: git status failed");
  } else {
    for (const line of unexpectedLines(before.lines, after.lines)) {
      const reported = `audit: unexpected ${line}`;
      lines.push(reported);
      changed.push(reported);
    }
  }
  const evidence = {
    harness: HARNESS_VERSION,
    revision: rev.sha,
    dirty: Boolean(rev.sha) && rev.dirty,
    boundToRevision,
    qualification: "full",
    checksOk: result.ok,
    ok: result.ok && boundToRevision && changed.length === 0,
    checks: Object.fromEntries(
      Object.entries(result.checks).map(([name, item]) => [
        name,
        { status: item.status, ...(item.metrics ? { metrics: item.metrics } : {}), lines: (item.lines ?? []).slice(0, 50) },
      ]),
    ),
    boundaries: result.boundaries.map((item) => ({ path: item, qualified: false })),
  };
  return { ok: evidence.ok, lines, evidence };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  if (process.argv.includes("--incremental") || process.argv.includes("--record")) {
    console.error("audit: incremental is not qualification");
    process.exit(1);
  }
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  const result = await audit(root);
  console.log(JSON.stringify(result.evidence));
  if (!result.ok) {
    for (const line of result.lines) console.error(line);
    process.exit(1);
  }
}
