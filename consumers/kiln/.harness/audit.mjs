import path from "node:path";
import { fileURLToPath } from "node:url";
import { runChecks } from "./run.mjs";

export async function audit(root) {
  return runChecks(path.resolve(root));
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  const result = await audit(root);
  if (!result.ok) {
    for (const line of result.lines) console.error(line);
    process.exit(1);
  }
}
