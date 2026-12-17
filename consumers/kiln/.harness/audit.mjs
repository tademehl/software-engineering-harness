import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HARNESS_VERSION } from "./manifest.mjs";
import { runChecks } from "./run.mjs";

function revision(root) {
  const sha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  const status = spawnSync("git", ["status", "--porcelain", "-uall", "--", "."], { cwd: root, encoding: "utf8" });
  if (sha.status !== 0 || status.status !== 0) return { sha: null, dirty: true };
  return { sha: sha.stdout.trim(), dirty: status.stdout.length > 0 };
}

export async function audit(root) {
  const resolved = path.resolve(root);
  const rev = revision(resolved);
  const result = await runChecks(resolved);
  const boundToRevision = Boolean(rev.sha) && !rev.dirty;
  const lines = [...result.lines];
  if (!rev.sha) lines.push("audit: tree is not a git revision");
  else if (rev.dirty) lines.push("audit: working tree is dirty; this is not a revision pass");
  const evidence = {
    harness: HARNESS_VERSION,
    revision: rev.sha,
    dirty: Boolean(rev.sha) && rev.dirty,
    boundToRevision,
    qualification: "full",
    checksOk: result.ok,
    ok: result.ok && boundToRevision,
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
