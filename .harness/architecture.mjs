import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { walkProject } from "./check.mjs";

const CODE = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".css", ".html", ".vue", ".svelte"]);
const ALLOWED_SCHEMES = new Set(["http", "https", "data", "node"]);
const SPECIFIER = /(?:\bfrom|\bimport|\brequire)\s*(?:\(\s*)?["']([A-Za-z][A-Za-z0-9+.-]*):/g;
const REFERENCE_DIR = ["design", "references"].join("/");

function schemeLines(file, rel) {
  const ext = path.extname(file);
  if (!CODE.has(ext)) return [];
  const text = fs.readFileSync(file, "utf8");
  const lines = [];
  SPECIFIER.lastIndex = 0;
  for (const match of text.matchAll(SPECIFIER)) {
    const scheme = match[1].toLowerCase();
    if (ALLOWED_SCHEMES.has(scheme)) continue;
    lines.push(`scheme import in ${rel}: ${scheme}`);
  }
  if (!rel.startsWith("design/") && !rel.startsWith(".harness/") && text.includes(REFERENCE_DIR)) {
    const label = rel.startsWith("src/") ? "src imports" : "imports";
    lines.push(`${label} ${REFERENCE_DIR}: ${rel}`);
  }
  return lines;
}

export function architectureCheck(root) {
  const resolved = path.resolve(root);
  const lines = [];
  const walked = walkProject(resolved);
  for (const rel of walked.symlinks) lines.push(`symlink was not scanned: ${rel}`);
  for (const file of walked.files) {
    if (file.rel !== "package.json" && path.basename(file.rel) === "package.json") {
      lines.push(`nested package.json: ${file.rel}`);
    }
    lines.push(...schemeLines(file.full, file.rel));
  }
  return { ok: lines.length === 0, status: lines.length === 0 ? "pass" : "fail", lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  const result = architectureCheck(root);
  if (!result.ok) {
    for (const line of result.lines) console.error(line);
    process.exit(1);
  }
}
