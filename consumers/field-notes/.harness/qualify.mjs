import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { walkProject } from "./check.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? process.cwd());
const own = spawnSync(process.execPath, [path.join(here, "audit.mjs"), root], {
  cwd: root,
  stdio: "inherit",
  timeout: 600000,
});
let failed = own.status !== 0;
for (const rel of walkProject(root).boundaries) {
  const child = path.join(root, rel);
  const result = spawnSync(process.execPath, [path.join(child, ".harness", "qualify.mjs")], {
    cwd: child,
    stdio: "inherit",
    timeout: 600000,
  });
  if (result.status !== 0) failed = true;
}
if (fs.existsSync(path.join(root, "harness", "check.test.mjs"))) {
  const tests = spawnSync(process.execPath, ["--test"], { cwd: root, stdio: "inherit", timeout: 600000 });
  if (tests.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
