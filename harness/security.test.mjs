import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function run(args, cwd) {
  return spawnSync(node, args, { cwd, encoding: "utf8", timeout: 30000 });
}

function copyProject(name) {
  const source = path.join(repo, "consumers", name);
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), `harness-${name}-`));
  fs.cpSync(source, dest, { recursive: true });
  return dest;
}

test("the repository and both consumers have no planted secrets", () => {
  for (const rel of [".", "consumers/field-notes", "consumers/kiln"]) {
    const result = run([path.join(repo, "harness", "security.mjs"), path.join(repo, rel)], repo);
    if (result.status !== 0) throw new Error(`${rel} failed\n${result.stderr}`);
  }
});

test("a planted private key, access key, live secret, and token fail", () => {
  const dir = copyProject("kiln");
  try {
    const header = ["-----BEGIN ", "PRIVATE KEY-----"].join("");
    const access = ["AK", "IA"].join("") + "0".repeat(16);
    const live = ["sk_", "live_"].join("") + "example";
    const jwt = ["eyJhbGciOiJub25lIn0", "eyJzdWIiOiJ4In0", "c2lnbmF0dXJl"].join(".");
    fs.writeFileSync(path.join(dir, "src", "key.txt"), `${header}\n`);
    fs.writeFileSync(path.join(dir, "src", "access.txt"), `${access}\n`);
    fs.writeFileSync(path.join(dir, "src", "live.txt"), `${live}\n`);
    fs.writeFileSync(path.join(dir, "src", "token.txt"), `${jwt}\n`);
    const failed = run([".harness/security.mjs"], dir);
    if (failed.status !== 1) throw new Error(`status ${failed.status}\n${failed.stderr}`);
    for (const expected of [
      "security: private key in src/key.txt",
      "security: access key in src/access.txt",
      "security: live secret in src/live.txt",
      "security: token in src/token.txt",
    ]) {
      if (!failed.stderr.includes(expected)) throw new Error(`missing ${expected}\n${failed.stderr}`);
    }
    if (failed.stderr.includes(header) || failed.stderr.includes(access) || failed.stderr.includes(jwt)) {
      throw new Error("the failure printed a secret value");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
