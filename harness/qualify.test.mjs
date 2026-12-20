import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

test("integration qualification does not hide a missing check from the suite", { timeout: 60000 }, () => {
  const source = fs.readFileSync(path.join(repo, "harness", "qualify.mjs"), "utf8");
  if (!source.includes("delete env.HARNESS_ON_INTEGRATION")) {
    throw new Error("qualify still passes HARNESS_ON_INTEGRATION into node --test");
  }
  const env = { ...process.env, HARNESS_ON_INTEGRATION: "1" };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(node, ["--test", "harness/ci.test.mjs"], {
    cwd: repo,
    encoding: "utf8",
    timeout: 60000,
    env,
  });
  if (result.status !== 0) {
    throw new Error(`CI suite lost fail-closed checks under integration env\n${result.stdout}\n${result.stderr}`);
  }
});
