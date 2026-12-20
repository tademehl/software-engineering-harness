import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check } from "./check.mjs";
import { gateDecision, markWorkflowRead } from "./hook.mjs";
import { REQUIRED_FILES } from "./manifest.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function run(args, cwd, input) {
  return spawnSync(node, args, {
    cwd,
    input,
    encoding: "utf8",
  });
}

function read(rel) {
  return fs.readFileSync(path.join(repo, rel));
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

test("the clean repository and both consumers pass", () => {
  for (const rel of [".", "consumers/field-notes", "consumers/kiln"]) {
    const result = run([".harness/check.mjs"], path.join(repo, rel));
    if (result.status !== 0) {
      throw new Error(`${rel} failed\n${result.stderr}`);
    }
  }
});

test("the adopted copies match the harness source and the lock", () => {
  for (const rel of [".", "consumers/field-notes", "consumers/kiln", "consumers/relay", "consumers/harbor"]) {
    const root = path.join(repo, rel);
    const lock = JSON.parse(fs.readFileSync(path.join(root, "harness.lock"), "utf8"));
    if (lock.version !== fs.readFileSync(path.join(repo, "VERSION"), "utf8").trim()) {
      throw new Error(`${rel} is not pinned to VERSION`);
    }
    for (const pinned of REQUIRED_FILES) {
      const adopted = path.join(root, pinned);
      const source = pinned.startsWith(".harness/")
        ? path.join(repo, "harness", pinned.slice(".harness/".length))
        : path.join(repo, "harness", "repeated-mistakes.mdc");
      if (!fs.readFileSync(source).equals(fs.readFileSync(adopted))) {
        throw new Error(`${rel} ${pinned} drifted from the harness source`);
      }
      if (lock.files[pinned] !== sha256(adopted)) {
        throw new Error(`${rel} lock does not pin ${pinned}`);
      }
    }
  }
});

test("a token file outside design fails, and an exception allows it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-defect-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "src", "tokens.css"), ":root { --color-ink: #111111; }\n");
    const failed = run([path.join(dir, ".harness", "check.mjs")], dir);
    if (failed.status !== 1 || !failed.stderr.includes("token file outside design/: src/tokens.css")) {
      throw new Error(`defect was not detected\nstatus=${failed.status}\n${failed.stderr}`);
    }
    fs.mkdirSync(path.join(dir, "design"));
    fs.writeFileSync(
      path.join(dir, "design", "exceptions.json"),
      `${JSON.stringify({ allow: [{ path: "src/tokens.css", id: "legacy-shell" }] }, null, 2)}\n`,
    );
    const allowed = run([path.join(dir, ".harness", "check.mjs")], dir);
    if (allowed.status !== 0) throw new Error(allowed.stderr);
    fs.writeFileSync(path.join(dir, "design", "exceptions.json"), `${JSON.stringify({ allow: [] }, null, 2)}\n`);
    fs.renameSync(path.join(dir, "src", "tokens.css"), path.join(dir, "design", "tokens.css"));
    const clean = run([path.join(dir, ".harness", "check.mjs")], dir);
    if (clean.status !== 0) throw new Error(clean.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a checker started from another directory still sees its own project", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-away-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "harness-cwd-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    fs.writeFileSync(path.join(dir, "brand.tokens.css"), ":root { --ink: #111111; }\n");
    const failed = run([path.join(dir, ".harness", "check.mjs")], outside);
    if (failed.status !== 1 || !failed.stderr.includes("token file outside design/: brand.tokens.css")) {
      throw new Error(`planted file was accepted from another directory\nstatus=${failed.status}\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("a nested project keeps its own design slot", () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "harness-parent-"));
  const child = path.join(parent, "child");
  try {
    fs.mkdirSync(child);
    run([path.join(repo, "harness", "adopt.mjs"), parent], repo);
    run([path.join(repo, "harness", "adopt.mjs"), child], repo);
    fs.mkdirSync(path.join(child, "design"));
    fs.writeFileSync(path.join(child, "design", "tokens.css"), ":root { --color-paper: #f4f1ea; }\n");
    if (check(parent).ok !== true) throw new Error("parent treated the child design as its own");
    fs.renameSync(path.join(child, "design", "tokens.css"), path.join(child, "tokens.css"));
    if (check(parent).ok !== true) throw new Error("parent scanned the child project");
    const childResult = check(child);
    if (childResult.ok || !childResult.lines.some((line) => line.includes("tokens.css"))) {
      throw new Error(`child boundary missed the token\n${childResult.lines.join("\n")}`);
    }
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test("a verification screenshot is not a project file and is not a pass", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-shot-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    fs.mkdirSync(path.join(dir, "design"));
    fs.writeFileSync(path.join(dir, "design", "after.png"), "not a comparison\n");
    const failed = check(dir);
    if (failed.ok || !failed.lines.includes("unexpected verification artifact: design/after.png")) {
      throw new Error(failed.lines.join("\n"));
    }
    fs.unlinkSync(path.join(dir, "design", "after.png"));
    fs.writeFileSync(path.join(dir, "design", "before.png"), "not a comparison\n");
    const before = check(dir);
    if (before.ok || !before.lines.includes("unexpected verification artifact: design/before.png")) {
      throw new Error(before.lines.join("\n"));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an application edit waits until AGENTS.md has been read", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-gate-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    const page = path.join(dir, "src", "App.tsx");
    const blocked = gateDecision({ tool_name: "Write", tool_input: { path: page }, cwd: dir }, "gate");
    if (blocked.permission !== "deny" || !blocked.agent_message.includes("AGENTS.md")) throw new Error(JSON.stringify(blocked));
    const report = gateDecision(
      { tool_name: "Write", tool_input: { path: path.join(dir, "engineering-report.md") }, cwd: dir },
      "gate",
    );
    if (report.permission !== "allow") throw new Error("the report was gated");
    const commit = gateDecision({ command: "git commit -m page", cwd: dir }, "shell");
    if (commit.permission !== "allow") throw new Error(JSON.stringify(commit));
    const qualify = gateDecision({ command: "node .harness/qualify.mjs", cwd: dir }, "shell");
    if (qualify.permission !== "allow") throw new Error(JSON.stringify(qualify));
    const redirected = gateDecision({ command: "printf x > src/App.tsx", cwd: dir }, "shell");
    if (redirected.permission !== "deny") throw new Error(JSON.stringify(redirected));
    markWorkflowRead(path.join(dir, "AGENTS.md"));
    const allowed = gateDecision({ tool_name: "Write", tool_input: { path: page }, cwd: dir }, "gate");
    if (allowed.permission !== "allow") throw new Error(JSON.stringify(allowed));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the second consumer is a separate design slot", () => {
  const consumer = path.join(repo, "consumers", "field-notes");
  const tokens = fs.readFileSync(path.join(consumer, "design", "tokens.css"), "utf8");
  const kiln = fs.readFileSync(path.join(repo, "consumers", "kiln", "design", "tokens.css"), "utf8");
  if (!tokens.includes("--color-ink") || !tokens.includes("--color-paper")) {
    throw new Error("field-notes design slot has no local tokens");
  }
  if (!kiln.includes("--log-ink") || kiln.includes("--color-ink") || kiln.includes("--color-paper")) {
    throw new Error("kiln design slot is not independent of field-notes");
  }
  const rootTokens = path.join(repo, "design", "tokens.css");
  if (fs.existsSync(rootTokens)) throw new Error("the harness project design slot must not carry the sample look");
  for (const file of fs.readdirSync(consumer, { recursive: true })) {
    const full = path.join(consumer, file);
    if (!fs.statSync(full).isFile()) continue;
    const ext = path.extname(full);
    if (file === path.join("design", "baseline.png")) continue;
    if ([".png", ".jpg", ".svg", ".woff", ".woff2", ".sql", ".env"].includes(ext)) {
      throw new Error(`unexpected asset in field-notes: ${file}`);
    }
  }
});

test("a tampered pin fails before the tree is trusted", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-pin-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    fs.appendFileSync(path.join(dir, ".harness", "check.mjs"), "\n");
    const result = check(dir);
    if (result.ok || !result.lines.some((line) => line.includes("pin mismatch"))) {
      throw new Error(`pin drift was not detected\n${result.lines.join("\n")}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("remove leaves the design slot and drops the pin", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-remove-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    fs.mkdirSync(path.join(dir, "design", "components"), { recursive: true });
    fs.writeFileSync(path.join(dir, "design", "tokens.css"), ":root {}\n");
    const removed = run([path.join(repo, "harness", "remove.mjs"), dir], repo);
    if (removed.status !== 0) throw new Error(removed.stderr);
    if (!fs.existsSync(path.join(dir, "design", "tokens.css"))) throw new Error("remove deleted design/");
    for (const rel of ["harness.lock", ".harness/check.mjs", ".cursor/hooks.json"]) {
      if (fs.existsSync(path.join(dir, rel))) throw new Error(`remove left ${rel}`);
    }
    const after = run([path.join(repo, "harness", "check.mjs"), dir], repo);
    if (after.status !== 1 || !after.stderr.includes("missing harness.lock")) {
      throw new Error(after.stderr);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function writeRelease(dir) {
  fs.mkdirSync(path.join(dir, "release"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "release", "apply.mjs"),
    'import fs from "node:fs";\nimport path from "node:path";\nfs.writeFileSync(path.join(process.argv[2], "out.txt"), "1\\n");\n',
  );
  fs.writeFileSync(
    path.join(dir, "release", "verify.mjs"),
    'import fs from "node:fs";\nimport path from "node:path";\nif (fs.readFileSync(path.join(process.argv[2], "out.txt"), "utf8") !== "1\\n") process.exit(1);\n',
  );
  fs.writeFileSync(
    path.join(dir, "release", "rollback.mjs"),
    'import fs from "node:fs";\nimport path from "node:path";\nfs.unlinkSync(path.join(process.argv[2], "out.txt"));\n',
  );
  fs.writeFileSync(
    path.join(dir, "release", "plan.json"),
    `${JSON.stringify({ steps: [{ id: "ship", apply: "release/apply.mjs", verify: "release/verify.mjs", rollback: "release/rollback.mjs" }] }, null, 2)}\n`,
  );
}

test("the stop hook asks for a fix only when the check fails", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-hook-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    writeRelease(dir);
    const passed = run([".harness/hook.mjs"], dir, JSON.stringify({ status: "completed" }));
    if (passed.stdout.trim() !== "{}") throw new Error(passed.stdout);
    fs.writeFileSync(path.join(dir, "brand.tokens.css"), ":root {}\n");
    const failed = run([".harness/hook.mjs"], dir, JSON.stringify({ status: "completed" }));
    const body = JSON.parse(failed.stdout);
    if (!body.followup_message || !body.followup_message.includes("brand.tokens.css")) {
      throw new Error(failed.stdout);
    }
    const aborted = run([".harness/hook.mjs"], dir, JSON.stringify({ status: "aborted" }));
    if (aborted.stdout.trim() !== "{}") throw new Error(aborted.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an empty lock, a missing hook, and a foreign version fail", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-empty-lock-"));
  try {
    run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    const lockPath = path.join(dir, "harness.lock");
    const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
    fs.writeFileSync(lockPath, `${JSON.stringify({ ...lock, files: {} }, null, 2)}\n`);
    const empty = run([path.join(dir, ".harness", "check.mjs")], dir);
    if (empty.status !== 1 || !empty.stderr.includes("pin missing")) throw new Error(`empty lock passed\n${empty.stderr}`);
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
    fs.unlinkSync(path.join(dir, ".cursor", "hooks.json"));
    const hook = run([path.join(dir, ".harness", "check.mjs")], dir);
    if (hook.status !== 1 || !hook.stderr.includes("missing harness stop hook")) throw new Error(hook.stderr);
    fs.writeFileSync(lockPath, `${JSON.stringify({ ...lock, version: "0.0.0" }, null, 2)}\n`);
    const version = run([path.join(repo, "harness", "check.mjs"), dir], repo);
    if (version.status !== 1 || !version.stderr.includes("0.0.0")) throw new Error(version.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("adopt keeps project files and existing hooks, and remove does not follow a tampered lock", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-keep-"));
  const outside = path.join(os.tmpdir(), `harness-outside-${process.pid}.txt`);
  try {
    fs.mkdirSync(path.join(dir, ".cursor", "rules"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".cursor", "hooks.json"),
      `${JSON.stringify({ version: 1, hooks: { stop: [{ command: "node scripts/project-stop.mjs" }] } }, null, 2)}\n`,
    );
    fs.writeFileSync(path.join(dir, ".cursor", "environment.json"), `${JSON.stringify({ install: "npm ci" })}\n`);
    fs.writeFileSync(path.join(dir, ".cursor", "rules", "local.mdc"), "project rule\n");
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "project instructions\n");
    fs.writeFileSync(path.join(dir, "engineering-report.md"), "project report\n");
    const adopted = run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    if (adopted.status !== 0) throw new Error(adopted.stderr);
    fs.writeFileSync(path.join(dir, ".harness", "project-notes.txt"), "keep me\n");
    const again = run([path.join(repo, "harness", "adopt.mjs"), dir], repo);
    if (again.status !== 0) throw new Error(again.stderr);
    if (fs.readFileSync(path.join(dir, ".harness", "project-notes.txt"), "utf8") !== "keep me\n") {
      throw new Error("adopt deleted an unrelated harness file");
    }
    const hooks = JSON.parse(fs.readFileSync(path.join(dir, ".cursor", "hooks.json"), "utf8"));
    const commands = hooks.hooks.stop.map((hook) => hook.command);
    if (!commands.includes("node scripts/project-stop.mjs") || !commands.includes("node .harness/hook.mjs")) {
      throw new Error(`hooks were not merged\n${JSON.stringify(hooks)}`);
    }
    if (fs.readFileSync(path.join(dir, ".cursor", "environment.json"), "utf8") !== `${JSON.stringify({ install: "npm ci" })}\n`) {
      throw new Error("adopt changed the cloud environment file");
    }
    fs.writeFileSync(outside, "keep\n");
    fs.mkdirSync(path.join(dir, "design"));
    fs.writeFileSync(path.join(dir, "design", "tokens.css"), ":root {}\n");
    const lock = JSON.parse(fs.readFileSync(path.join(dir, "harness.lock"), "utf8"));
    lock.files["design/tokens.css"] = "deadbeef";
    lock.files["../outside.txt"] = "deadbeef";
    fs.writeFileSync(path.join(dir, "harness.lock"), `${JSON.stringify(lock, null, 2)}\n`);
    const removed = run([path.join(repo, "harness", "remove.mjs"), dir], repo);
    if (removed.status !== 0) throw new Error(removed.stderr);
    if (!fs.existsSync(path.join(dir, "design", "tokens.css"))) throw new Error("remove deleted design/tokens.css");
    if (fs.readFileSync(outside, "utf8") !== "keep\n") throw new Error("remove followed a path outside the project");
    if (!fs.existsSync(path.join(dir, ".harness", "project-notes.txt"))) throw new Error("remove deleted an unrelated file");
    const after = JSON.parse(fs.readFileSync(path.join(dir, ".cursor", "hooks.json"), "utf8"));
    if (after.hooks.stop.some((hook) => hook.command === "node .harness/hook.mjs")) throw new Error("remove left the harness hook");
    if (after.hooks.preToolUse) throw new Error("remove left the edit gate");
    if (!after.hooks.stop.some((hook) => hook.command === "node scripts/project-stop.mjs")) throw new Error("remove deleted a project hook");
    if (!fs.existsSync(path.join(dir, ".cursor", "environment.json"))) throw new Error("remove deleted the cloud environment");
    if (!fs.existsSync(path.join(dir, ".cursor", "rules", "local.mdc"))) throw new Error("remove deleted a project rule");
    if (fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8") !== "project instructions\n") throw new Error("adopt replaced AGENTS.md");
    if (fs.readFileSync(path.join(dir, "engineering-report.md"), "utf8") !== "project report\n") {
      throw new Error("adopt replaced the engineering report");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { force: true });
  }
});
