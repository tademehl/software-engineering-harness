import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { walkProject } from "./check.mjs";
import { qualifyIntegration } from "./report.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

function qualifyTree(root) {
  const own = spawnSync(process.execPath, [path.join(here, "audit.mjs"), root], {
    cwd: root,
    stdio: "inherit",
    timeout: 3600000,
  });
  let failed = own.status !== 0;
  for (const rel of walkProject(root).boundaries) {
    const child = path.join(root, rel);
    const result = spawnSync(process.execPath, [path.join(child, ".harness", "qualify.mjs")], {
      cwd: child,
      stdio: "inherit",
      timeout: 3600000,
    });
    if (result.status !== 0) failed = true;
  }
  if (fs.existsSync(path.join(root, "harness", "check.test.mjs"))) {
    const env = { ...process.env };
    delete env.HARNESS_ON_INTEGRATION;
    const tests = spawnSync(process.execPath, ["--test"], { cwd: root, stdio: "inherit", timeout: 3600000, env });
    if (tests.status !== 0) failed = true;
  }
  return failed;
}

const root = path.resolve(process.argv[2] ?? process.cwd());
let failed = qualifyTree(root);
if (!failed) {
  const integrated = qualifyIntegration(root, (dir) => {
    const result = spawnSync(process.execPath, [path.join(dir, ".harness", "qualify.mjs")], {
      cwd: dir,
      stdio: "inherit",
      env: { ...process.env, HARNESS_ON_INTEGRATION: "1" },
      timeout: 3600000,
    });
    return result.status ?? 1;
  });
  if (integrated !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
