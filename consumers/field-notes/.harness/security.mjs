import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRECTORIES = new Set([".git", "node_modules", ".harness"]);
const BINARY = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".wasm", ".pdf", ".zip", ".gz",
]);
const MAX_BYTES = 1_000_000;

const privateKey = ["-----BEGIN ", "PRIVATE KEY-----"].join("");
const accessKey = new RegExp(["AK", "IA"].join("") + "[0-9A-Z]{16}");
const liveSecret = ["sk_", "live_"].join("");
const token = new RegExp(
  ["ey", "J"].join("") + "[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}",
);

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

export function securityCheck(root) {
  const resolved = path.resolve(root);
  const lines = [];
  walk(resolved, (full, rel) => {
    if (BINARY.has(path.extname(full).toLowerCase())) return;
    const stat = fs.statSync(full);
    if (stat.size > MAX_BYTES) return;
    const text = fs.readFileSync(full, "utf8");
    if (text.includes("\0")) return;
    if (text.includes(privateKey)) lines.push(`security: private key in ${rel}`);
    if (accessKey.test(text)) lines.push(`security: access key in ${rel}`);
    if (text.includes(liveSecret)) lines.push(`security: live secret in ${rel}`);
    if (token.test(text)) lines.push(`security: token in ${rel}`);
  });
  return { ok: lines.length === 0, lines };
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
