import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openPage } from "./browser.mjs";

export function pagePath(root) {
  return path.join(path.resolve(root), "src", "index.html");
}

export async function browserCheck(root) {
  const resolved = path.resolve(root);
  if (!fs.existsSync(path.join(resolved, "src"))) return { ok: true, lines: [] };
  if (!fs.existsSync(pagePath(resolved))) return { ok: false, lines: ["browser: missing src/index.html"] };
  const lines = [];
  await openPage(resolved, async (page) => {
    const title = await page.evaluate("document.title");
    if (!String(title ?? "").trim()) lines.push("browser: document title is empty");
    const clicked = await page.click('[data-check="reveal"]');
    if (!clicked) lines.push('browser: data-check="reveal" was not found');
    const state = await page.evaluate(`(() => {
      const el = document.querySelector('[data-check="result"]');
      if (!el) return "missing";
      const style = getComputedStyle(el);
      const shown = !el.hidden && style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0;
      if (!shown) return "hidden";
      if (!(el.textContent || "").trim()) return "empty";
      return "shown";
    })()`);
    if (state !== "shown") {
      const detail = state === "missing" ? "is missing" : "stayed hidden";
      lines.push(`browser: data-check="result" ${detail} after the click`);
    }
    for (const error of page.exceptions) lines.push(`browser: uncaught exception: ${error}`);
  });
  return { ok: lines.length === 0, lines };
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
