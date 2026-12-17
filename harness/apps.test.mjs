import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function run(script, cwd) {
  return spawnSync(node, [script], { cwd, encoding: "utf8", timeout: 180000 });
}

test("Relay and Harbor are separate checked applications", { timeout: 180000 }, () => {
  const relayPkg = JSON.parse(fs.readFileSync(path.join(repo, "consumers", "relay", "package.json"), "utf8"));
  const harborPkg = JSON.parse(fs.readFileSync(path.join(repo, "consumers", "harbor", "package.json"), "utf8"));
  if (!relayPkg.devDependencies?.vite || !harborPkg.dependencies?.next) throw new Error("apps are not Vite and Next");
  const relayTokens = fs.readFileSync(path.join(repo, "consumers", "relay", "design", "tokens.css"), "utf8");
  const harborTokens = fs.readFileSync(path.join(repo, "consumers", "harbor", "design", "tokens.css"), "utf8");
  const notesTokens = fs.readFileSync(path.join(repo, "consumers", "field-notes", "design", "tokens.css"), "utf8");
  if (relayTokens === harborTokens || relayTokens === notesTokens || harborTokens === notesTokens) {
    throw new Error("applications share a design identity");
  }
  const architecture = run(path.join(repo, ".harness", "architecture.mjs"), repo);
  if (architecture.status !== 0 || architecture.stderr.includes("relay/package.json") || architecture.stderr.includes("harbor/package.json")) {
    throw new Error(`parent scanned a nested application\n${architecture.stderr}`);
  }
  for (const name of ["relay", "harbor"]) {
    const cwd = path.join(repo, "consumers", name);
    for (const script of ["dependency.mjs", "typescript.mjs", "browser-check.mjs", "visual.mjs", "release.mjs"]) {
      const result = run(path.join(cwd, ".harness", script), cwd);
      if (result.status !== 0) throw new Error(`${name} ${script} failed\n${result.stderr}\n${result.stdout}`);
    }
    const performance = run(path.join(cwd, ".harness", "performance.mjs"), cwd);
    if (performance.status !== 0 || !/lcpMs=[1-9]/.test(performance.stdout)) {
      throw new Error(`${name} performance failed\n${performance.stderr}\n${performance.stdout}`);
    }
  }
});

test("a TypeScript error fails the check", () => {
  const source = path.join(repo, "consumers", "relay");
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "harness-relay-"));
  try {
    fs.cpSync(source, dest, {
      recursive: true,
      filter: (src) => !src.split(path.sep).includes("node_modules") && !src.split(path.sep).includes("dist"),
    });
    fs.symlinkSync(path.join(source, "node_modules"), path.join(dest, "node_modules"), "dir");
    fs.writeFileSync(path.join(dest, "src", "broken.ts"), "export const count: number = \"relay\";\n");
    const result = run(path.join(dest, ".harness", "typescript.mjs"), dest);
    if (result.status !== 1 || !result.stderr.includes("typescript: tsc failed")) {
      throw new Error(`type error was not detected\n${result.stderr}`);
    }
  } finally {
    fs.rmSync(dest, { recursive: true, force: true });
  }
});
