import path from "node:path";
import { fileURLToPath } from "node:url";
import { architectureCheck } from "./architecture.mjs";
import { browserCheck } from "./browser-check.mjs";
import { check } from "./check.mjs";
import { dependencyCheck } from "./dependency.mjs";
import { performanceCheck } from "./performance.mjs";
import { releaseCheck } from "./release.mjs";
import { ciCheck, reportCheck } from "./report.mjs";
import { securityCheck } from "./security.mjs";
import { typescriptCheck } from "./typescript.mjs";
import { visualCheck } from "./visual.mjs";

const checks = [
  ["design-slot", (root) => check(root)],
  ["dependency", (root) => dependencyCheck(root)],
  ["architecture", (root) => architectureCheck(root)],
  ["typescript", (root) => typescriptCheck(root)],
  ["security", (root) => securityCheck(root)],
  ["browser", (root) => browserCheck(root)],
  ["visual", (root) => visualCheck(root)],
  ["performance", (root) => performanceCheck(root)],
  ["release", (root) => releaseCheck(root)],
  ["report", (root) => reportCheck(root)],
  ["ci", (root) => ciCheck(root)],
];

const skipWhenIncremental = new Set(["typescript", "browser", "visual", "performance", "release", "ci"]);

export function checkNames() {
  return checks.map(([name]) => name);
}

export async function runChecks(root, options = {}) {
  const report = {};
  const lines = [];
  let boundaries = [];
  for (const [name, run] of checks) {
    if (options.incremental && skipWhenIncremental.has(name)) {
      report[name] = { status: "not-run", lines: [] };
      continue;
    }
    let result;
    try {
      result = await run(root);
    } catch (error) {
      result = { ok: false, status: "fail", lines: [error.message] };
    }
    const status = result.status ?? (result.ok ? "pass" : "fail");
    report[name] = { status, lines: result.lines ?? [] };
    if (result.metrics) report[name].metrics = result.metrics;
    if (result.boundaries) boundaries = result.boundaries;
    if (name === "ci" && status === "not-applicable" && !(result.lines ?? []).includes("ci: no remote")) {
      report[name] = { status: "fail", lines: [...(result.lines ?? []), "ci: not-applicable is not a qualification pass"] };
      lines.push("ci: not-applicable is not a qualification pass");
      continue;
    }
    if (status !== "fail") continue;
    for (const line of result.lines ?? []) {
      lines.push(line.startsWith(`${name}:`) ? line : `${name}: ${line}`);
    }
  }
  return {
    ok: lines.length === 0,
    lines,
    checks: report,
    boundaries,
    qualification: options.incremental ? "incomplete" : "full",
  };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const incremental = process.argv.includes("--incremental");
  const args = process.argv.slice(2).filter((arg) => arg !== "--incremental");
  if (incremental) console.log("qualification: incomplete");
  const root = args[0] ? path.resolve(args[0]) : process.cwd();
  const result = await runChecks(root, { incremental });
  if (!result.ok) {
    for (const line of result.lines) console.error(line);
    process.exit(1);
  }
}
