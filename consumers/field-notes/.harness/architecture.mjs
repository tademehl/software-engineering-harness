import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRECTORIES = new Set([".git", "node_modules", ".harness"]);
const CODE = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".css", ".html", ".vue", ".svelte"]);
const ALLOWED_SCHEMES = new Set(["http", "https", "data", "node"]);
const SPECIFIER = /(?:\bfrom|\bimport|\brequire)\s*(?:\(\s*)?["']([A-Za-z][A-Za-z0-9+.-]*):/g;
const REFERENCE_DIR = "design/references";

function walk(root, visit) {
  const enter = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (ent.isDirectory()) {
        if (SKIP_DIRECTORIES.has(ent.name)) continue;
        if (rel !== "" && fs.existsSync(path.join(full, "harness.lock"))) continue;
        enter(full);
        continue;
      }
      if (ent.isFile()) visit(full, rel);
    }
  };
  enter(root);
}

function schemeLines(file, rel) {
  const ext = path.extname(file);
  if (!CODE.has(ext)) return [];
  const text = fs.readFileSync(file, "utf8");
  if (text.includes("\0")) return [];
  const lines = [];
  SPECIFIER.lastIndex = 0;
  for (const match of text.matchAll(SPECIFIER)) {
    const scheme = match[1].toLowerCase();
    if (ALLOWED_SCHEMES.has(scheme)) continue;
    lines.push(`scheme import in ${rel}: ${scheme}`);
  }
  return lines;
}

export function architectureCheck(root) {
  const resolved = path.resolve(root);
  const lines = [];
  walk(resolved, (full, rel) => {
    if (rel !== "package.json" && path.basename(rel) === "package.json") {
      lines.push(`nested package.json: ${rel}`);
    }
    lines.push(...schemeLines(full, rel));
    if (rel.startsWith("src/") && CODE.has(path.extname(full))) {
      const text = fs.readFileSync(full, "utf8");
      if (text.includes(REFERENCE_DIR)) lines.push(`src imports ${REFERENCE_DIR}: ${rel}`);
    }
  });
  return { ok: lines.length === 0, lines };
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
