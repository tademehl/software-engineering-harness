import path from "node:path";
import { fileURLToPath } from "node:url";
import { interact } from "./interact.mjs";
import { detectSurface, withSurface } from "./surface.mjs";

export async function browserCheck(root) {
  if (detectSurface(root).kind === "none") return { ok: true, status: "not-applicable", lines: [] };
  const lines = [];
  await withSurface(root, async (page) => {
    lines.push(...(await interact(page)));
  });
  return { ok: lines.length === 0, status: lines.length === 0 ? "pass" : "fail", lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  try {
    const result = await browserCheck(root);
    if (!result.ok) {
      for (const line of result.lines) console.error(line);
      process.exit(1);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
