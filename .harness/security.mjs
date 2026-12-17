import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unignoredGenerated, unignoredNodeModules, walkProject } from "./check.mjs";

const MAX_BYTES = 50 * 1024 * 1024;
const privateKeyHeaders = ["PRIVATE KEY-----", "RSA PRIVATE KEY-----", "OPENSSH PRIVATE KEY-----", "EC PRIVATE KEY-----", "DSA PRIVATE KEY-----"].map(
  (label) => Buffer.from(`-----BEGIN ${label}`),
);
const accessKey = new RegExp(["AK", "IA"].join("") + "[0-9A-Z]{16}");
const liveSecret = ["sk_", "live_"].join("");
const token = new RegExp(["ey", "J"].join("") + "[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}");

function underBoundary(rel, boundaries) {
  return boundaries.some((boundary) => rel === boundary || rel.startsWith(`${boundary}/`));
}

function trackedFiles(root) {
  const result = spawnSync("git", ["ls-files", "-z", "--cached", "--", "."], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) return [];
  return result.stdout.split("\0").filter((rel) => rel && !rel.split("/").includes(".."));
}

function scanBytes(rel, buf, lines) {
  const text = buf.toString("latin1");
  if (privateKeyHeaders.some((header) => buf.includes(header))) lines.push(`security: private key in ${rel}`);
  if (accessKey.test(text)) lines.push(`security: access key in ${rel}`);
  if (text.includes(liveSecret)) lines.push(`security: live secret in ${rel}`);
  if (token.test(text)) lines.push(`security: token in ${rel}`);
}

function scanFile(root, rel, lines) {
  const full = path.join(root, rel);
  let stat;
  try {
    stat = fs.lstatSync(full);
  } catch {
    lines.push(`security: unreadable ${rel}`);
    return;
  }
  if (stat.isSymbolicLink()) {
    lines.push(`security: symlink was not scanned: ${rel}`);
    return;
  }
  if (!stat.isFile()) return;
  if (stat.size > MAX_BYTES) {
    lines.push(`security: unscanned large file ${rel}`);
    return;
  }
  scanBytes(rel, fs.readFileSync(full), lines);
}

function filesUnder(root, dirRel, lines, seen) {
  const dir = path.join(root, dirRel);
  const enter = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      lines.push(`security: unreadable ${path.relative(root, current).split(path.sep).join("/")}`);
      return;
    }
    for (const ent of entries) {
      const full = path.join(current, ent.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (seen.has(rel)) continue;
      seen.add(rel);
      if (ent.isSymbolicLink()) {
        lines.push(`security: symlink was not scanned: ${rel}`);
        continue;
      }
      if (ent.isDirectory()) {
        enter(full);
        continue;
      }
      if (ent.isFile()) scanFile(root, rel, lines);
    }
  };
  enter(dir);
}

function hideBypassFiles(root) {
  const moved = [];
  const stash = fs.mkdtempSync(path.join(os.tmpdir(), "harness-gitleaks-"));
  const names = new Set([".gitleaksignore"]);
  const enter = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === ".git" || ent.name === "node_modules" || ent.name === ".harness") continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        enter(full);
        continue;
      }
      if (!names.has(ent.name) || !ent.isFile()) continue;
      const dest = path.join(stash, String(moved.length));
      fs.renameSync(full, dest);
      moved.push({ full, dest });
    }
  };
  enter(root);
  return () => {
    for (const item of moved.reverse()) fs.renameSync(item.dest, item.full);
    fs.rmSync(stash, { recursive: true, force: true });
  };
}

function formatFinding(root, finding) {
  const file = typeof finding.File === "string" ? path.relative(root, path.resolve(finding.File)).split(path.sep).join("/") : "unknown";
  const rule = typeof finding.RuleID === "string" ? finding.RuleID : "leak";
  return `security: gitleaks ${rule} in ${file}`;
}

function trackedGeneratedFindings(root) {
  const files = trackedFiles(root).filter((rel) => {
    const parts = rel.split("/");
    return parts.includes(".next") && !parts.includes("node_modules");
  });
  if (files.length === 0) return [];
  const bare = path.join(os.tmpdir(), `harness-gitleaks-tracked-${process.pid}.toml`);
  fs.writeFileSync(bare, 'title = "harness-tracked"\n\n[extend]\nuseDefault = true\n');
  const lines = [];
  try {
    for (const rel of files) {
      const report = path.join(os.tmpdir(), `harness-gitleaks-file-${process.pid}.json`);
      const result = spawnSync(
        "gitleaks",
        [
          "detect",
          "--no-git",
          "--no-banner",
          "--redact=100",
          "--ignore-gitleaks-allow",
          "--source",
          path.join(root, rel),
          "--config",
          bare,
          "--report-format",
          "json",
          "--report-path",
          report,
          "--exit-code",
          "1",
        ],
        { encoding: "utf8", timeout: 60000 },
      );
      if (result.status === 0) {
        fs.rmSync(report, { force: true });
        continue;
      }
      if (!fs.existsSync(report)) {
        lines.push(`security: gitleaks did not report a result for ${rel}`);
        continue;
      }
      const findings = JSON.parse(fs.readFileSync(report, "utf8"));
      fs.rmSync(report, { force: true });
      if (Array.isArray(findings)) lines.push(...findings.map((finding) => formatFinding(root, finding)));
    }
  } finally {
    fs.rmSync(bare, { force: true });
  }
  return lines;
}

function gitleaksLines(root) {
  const config = path.join(path.dirname(fileURLToPath(import.meta.url)), "gitleaks.toml");
  if (!fs.existsSync(config)) return ["security: gitleaks config is missing"];
  const ignore = path.join(os.tmpdir(), `harness-gitleaks-ignore-${process.pid}`);
  fs.writeFileSync(ignore, "");
  const report = path.join(os.tmpdir(), `harness-gitleaks-${process.pid}.json`);
  const restore = hideBypassFiles(root);
  try {
    const result = spawnSync(
      "gitleaks",
      [
        "detect",
        "--no-git",
        "--no-banner",
        "--redact=100",
        "--ignore-gitleaks-allow",
        "--source",
        root,
        "--config",
        config,
        "--gitleaks-ignore-path",
        ignore,
        "--report-format",
        "json",
        "--report-path",
        report,
        "--exit-code",
        "1",
      ],
      { encoding: "utf8", timeout: 180000 },
    );
    if (result.error && result.error.code === "ENOENT") return ["security: gitleaks is not installed"];
    if (result.error) return [`security: gitleaks ${result.error.message}`];
    const lines = [];
    if (result.status !== 0) {
      if (!fs.existsSync(report)) {
        const detail = `${result.stderr || ""}${result.stdout || ""}`.trim().slice(0, 180);
        return [`security: gitleaks did not report a result${detail ? `: ${detail}` : ""}`];
      }
      const findings = JSON.parse(fs.readFileSync(report, "utf8"));
      if (!Array.isArray(findings)) return ["security: gitleaks report was not a list"];
      lines.push(...findings.map((finding) => formatFinding(root, finding)));
    }
    lines.push(...trackedGeneratedFindings(root));
    return lines;
  } finally {
    restore();
    fs.rmSync(ignore, { force: true });
    fs.rmSync(report, { force: true });
  }
}

export function securityCheck(root) {
  const resolved = path.resolve(root);
  const lines = [];
  const walked = walkProject(resolved);
  for (const rel of walked.symlinks) lines.push(`security: symlink was not scanned: ${rel}`);
  const seen = new Set();
  const consider = (rel) => {
    if (!rel || seen.has(rel) || underBoundary(rel, walked.boundaries)) return;
    seen.add(rel);
    scanFile(resolved, rel, lines);
  };
  for (const file of walked.files) consider(file.rel);
  for (const rel of trackedFiles(resolved)) consider(rel);
  for (const rel of [...unignoredNodeModules(resolved), ...unignoredGenerated(resolved)]) filesUnder(resolved, rel, lines, seen);
  lines.push(...gitleaksLines(resolved));
  return { ok: lines.length === 0, status: lines.length === 0 ? "pass" : "fail", lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  const result = securityCheck(root);
  if (!result.ok) {
    for (const line of result.lines) console.error(line);
    process.exit(1);
  }
}
