import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { walkProject } from "./check.mjs";
import { qualifyIntegration } from "./report.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

function gitHead(root) {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

function onlyMissingMergeCi(stderr, sha) {
  const lines = String(stderr ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return Boolean(sha) && lines.length > 0 && lines.every((line) => line === `ci: no completed run for ${sha}`);
}

function runCaptured(command, args, cwd, env) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 3600000,
    env,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return result;
}

function qualifyTree(root) {
  const integrating = process.env.HARNESS_ON_INTEGRATION === "1";
  const own = integrating
    ? runCaptured(process.execPath, [path.join(here, "audit.mjs"), root], root)
    : spawnSync(process.execPath, [path.join(here, "audit.mjs"), root], {
        cwd: root,
        stdio: "inherit",
        timeout: 3600000,
      });
  let failed = own.status !== 0;
  if (failed && integrating && onlyMissingMergeCi(own.stderr, gitHead(root))) failed = false;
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
