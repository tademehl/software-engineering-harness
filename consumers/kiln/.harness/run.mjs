import path from "node:path";
import { fileURLToPath } from "node:url";
import { architectureCheck } from "./architecture.mjs";
import { browserCheck } from "./browser-check.mjs";
import { check } from "./check.mjs";
import { performanceCheck } from "./performance.mjs";
import { releaseCheck } from "./release.mjs";
import { securityCheck } from "./security.mjs";
import { visualCheck } from "./visual.mjs";

const checks = [
  ["design-slot", (root) => check(root)],
  ["browser", (root) => browserCheck(root)],
  ["architecture", (root) => architectureCheck(root)],
  ["visual", (root) => visualCheck(root)],
  ["performance", (root) => performanceCheck(root)],
  ["security", (root) => securityCheck(root)],
  ["release", (root) => releaseCheck(root)],
];

export async function runChecks(root) {
  const lines = [];
  for (const [name, run] of checks) {
    let result;
    try {
      result = await run(root);
    } catch (error) {
      result = { ok: false, lines: [error.message] };
    }
    if (result.ok) continue;
    for (const line of result.lines ?? []) {
      lines.push(line.startsWith(`${name}:`) ? line : `${name}: ${line}`);
    }
  }
  return { ok: lines.length === 0, lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  const result = await runChecks(root);
  if (!result.ok) {
    for (const line of result.lines) console.error(line);
    process.exit(1);
  }
}
