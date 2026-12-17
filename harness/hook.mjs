import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runChecks } from "./run.mjs";

const APP_EXT = new Set([".tsx", ".jsx", ".vue", ".svelte", ".html"]);
const SOURCE_EXT = new Set([".ts", ".js", ".css", ".mjs"]);
const READ_TOOLS = new Set([
  "Read",
  "Grep",
  "Glob",
  "WebSearch",
  "WebFetch",
  "Task",
  "AwaitShell",
  "GetDynamicTools",
  "CallDynamicTool",
  "ListMcpResources",
  "FetchMcpResource",
]);

const DENY = {
  permission: "deny",
  user_message: "Read AGENTS.md before changing application code.",
  agent_message:
    "Read AGENTS.md before changing application code. Run node .harness/qualify.mjs before integration or deployment, not before each commit.",
};

function readInput(raw) {
  if (!raw || !raw.trim()) return {};
  return JSON.parse(raw);
}

function stampPath(agentsFile) {
  const key = crypto.createHash("sha256").update(path.resolve(agentsFile)).digest("hex");
  return path.join(os.tmpdir(), "harness-seen", key);
}

export function markWorkflowRead(file) {
  if (path.basename(file) !== "AGENTS.md") return;
  const stamp = stampPath(file);
  fs.mkdirSync(path.dirname(stamp), { recursive: true });
  fs.writeFileSync(stamp, "");
}

function workflowFiles(file) {
  let dir = path.resolve(file);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) dir = path.dirname(dir);
  const found = [];
  while (true) {
    const candidate = path.join(dir, "AGENTS.md");
    if (fs.existsSync(candidate)) found.push(candidate);
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return found;
}

export function workflowRead(file) {
  const found = workflowFiles(file);
  if (found.length === 0) return true;
  return found.some((agents) => fs.existsSync(stampPath(agents)));
}

export function isApplicationPath(file) {
  const rel = path.resolve(file).split(path.sep).join("/");
  if (
    rel.includes("/.harness/") ||
    rel.includes("/.cursor/") ||
    rel.includes("/node_modules/") ||
    rel.includes("/design/") ||
    rel.endsWith("/AGENTS.md") ||
    rel.endsWith("/engineering-report.md")
  ) {
    return false;
  }
  const ext = path.extname(rel);
  if (APP_EXT.has(ext)) return true;
  return /\/(src|app|pages)\//.test(rel) && SOURCE_EXT.has(ext);
}

function asObject(value) {
  if (value && typeof value === "object") return value;
  if (typeof value === "string" && value.trim().startsWith("{")) {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return {};
}

function pathsOf(input) {
  const body = asObject(input);
  const found = [];
  for (const key of ["file_path", "path", "target_file", "notebook_path", "target_notebook"]) {
    if (typeof body[key] === "string") found.push(body[key]);
  }
  return found;
}

export function writtenApplicationPaths(command, cwd) {
  if (typeof command !== "string" || command === "") return [];
  const writes = /(?:>>?|\btee\b|\bsed\s+-i|\bperl\s+-i|\bcp\b|\bmv\b|\bdd\b|git\s+apply|\bpatch\b|node\s+-e|python(?:3)?\s+-c)/.test(
    command,
  );
  if (!writes) return [];
  const base = cwd ? path.resolve(cwd) : process.cwd();
  const found = [];
  for (const token of command.split(/[\s"'`;&|<>]+/)) {
    if (!token || token.startsWith("-")) continue;
    const candidate = path.resolve(base, token);
    if (isApplicationPath(candidate)) found.push(candidate);
  }
  return found;
}

export function gateDecision(input, mode) {
  if (mode === "shell") {
    const targets = writtenApplicationPaths(input.command, input.cwd);
    return targets.some((file) => !workflowRead(file)) ? DENY : { permission: "allow" };
  }
  if (READ_TOOLS.has(input.tool_name)) return { permission: "allow" };
  const cwd = input.cwd || process.cwd();
  const body = asObject(input.tool_input);
  if (input.tool_name === "Shell") {
    const command = typeof body.command === "string" ? body.command : "";
    const work = typeof body.working_directory === "string" ? body.working_directory : cwd;
    const targets = writtenApplicationPaths(command, work);
    return targets.some((file) => !workflowRead(file)) ? DENY : { permission: "allow" };
  }
  for (const rel of pathsOf(body)) {
    const full = path.resolve(cwd, rel);
    if (isApplicationPath(full) && !workflowRead(full)) return DENY;
  }
  return { permission: "allow" };
}

async function stop(input) {
  if (input.status && input.status !== "completed") {
    process.stdout.write("{}\n");
    return;
  }
  let result;
  try {
    result = await runChecks(process.cwd());
  } catch (error) {
    result = { ok: false, lines: [error.message] };
  }
  if (result.ok) {
    process.stdout.write("{}\n");
    return;
  }
  process.stdout.write(
    `${JSON.stringify({
      followup_message: `Harness checks failed: ${result.lines.join("; ")}.`,
    })}\n`,
  );
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const mode = process.argv[2] ?? "stop";
  const input = readInput(fs.readFileSync(0, "utf8"));
  if (mode === "read") {
    if (typeof input.file_path === "string") markWorkflowRead(input.file_path);
    process.stdout.write(`${JSON.stringify({ permission: "allow" })}\n`);
  } else if (mode === "gate" || mode === "shell") {
    process.stdout.write(`${JSON.stringify(gateDecision(input, mode))}\n`);
  } else {
    await stop(input);
  }
}
