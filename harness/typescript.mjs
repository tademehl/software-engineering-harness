import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isolateProject } from "./surface.mjs";

export function typescriptCheck(root) {
  const resolved = path.resolve(root);
  const tsconfig = path.join(resolved, "tsconfig.json");
  if (!fs.existsSync(tsconfig)) return { ok: true, status: "not-applicable", lines: [] };
  const tsc = path.join(resolved, "node_modules", "typescript", "lib", "tsc.js");
  if (!fs.existsSync(tsc)) return { ok: false, status: "fail", lines: ["typescript: tsc is not installed"] };
  const dest = isolateProject(resolved);
  const result = spawnSync(process.execPath, [path.join(dest, "node_modules", "typescript", "lib", "tsc.js"), "--noEmit", "--pretty", "false", "-p", path.join(dest, "tsconfig.json")], {
    cwd: dest,
    encoding: "utf8",
    timeout: 120000,
  });
  fs.rmSync(dest, { recursive: true, force: true });
  if (result.status === 0) return { ok: true, status: "pass", lines: [] };
  const detail = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim().split(/\r?\n/).slice(0, 20);
  return { ok: false, status: "fail", lines: ["typescript: tsc failed", ...detail.filter(Boolean)] };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  const result = typescriptCheck(root);
  if (!result.ok) {
    for (const line of result.lines) console.error(line);
    process.exit(1);
  }
}
