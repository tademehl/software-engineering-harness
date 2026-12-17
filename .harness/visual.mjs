import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openPage } from "./browser.mjs";

const MEASURE = `(() => {
  const parse = (value) => {
    const match = String(value).match(/rgba?\\(\\s*([\\d.]+)\\s*,\\s*([\\d.]+)\\s*,\\s*([\\d.]+)(?:\\s*,\\s*([\\d.]+))?\\s*\\)/);
    if (!match) return null;
    return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]), a: match[4] === undefined ? 1 : Number(match[4]) };
  };
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (color) => 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
  const opaque = (el) => {
    let r = 255;
    let g = 255;
    let b = 255;
    const chain = [];
    let node = el;
    while (node) {
      chain.push(node);
      node = node.parentElement;
    }
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      const parsed = parse(getComputedStyle(chain[i]).backgroundColor);
      if (!parsed || parsed.a === 0) continue;
      r = parsed.r * parsed.a + r * (1 - parsed.a);
      g = parsed.g * parsed.a + g * (1 - parsed.a);
      b = parsed.b * parsed.a + b * (1 - parsed.a);
    }
    return { r, g, b };
  };
  const visible = (el) => {
    const style = getComputedStyle(el);
    return !el.hidden && style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0;
  };
  const contrast = [];
  const images = [];
  for (const el of document.querySelectorAll("body *")) {
    if (!visible(el)) continue;
    if (el.tagName === "IMG" && !el.hasAttribute("alt")) images.push("img");
    const text = [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent).join("").trim();
    if (!text) continue;
    const fg = parse(getComputedStyle(el).color);
    if (!fg) continue;
    const bg = opaque(el);
    const front = {
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
    };
    const lighter = Math.max(luminance(front), luminance(bg));
    const darker = Math.min(luminance(front), luminance(bg));
    const ratio = (lighter + 0.05) / (darker + 0.05);
    if (ratio < 4.5) contrast.push({ ratio: Number(ratio.toFixed(2)), text: text.slice(0, 40) });
  }
  return { contrast, images };
})()`;

export async function visualCheck(root) {
  const resolved = path.resolve(root);
  if (!fs.existsSync(path.join(resolved, "src"))) return { ok: true, lines: [] };
  if (!fs.existsSync(path.join(resolved, "src", "index.html"))) {
    return { ok: false, lines: ["visual: missing src/index.html"] };
  }
  let measured;
  await openPage(resolved, async (page) => {
    await page.click('[data-check="reveal"]');
    measured = await page.evaluate(MEASURE);
    if (page.exceptions.length) measured.exceptions = page.exceptions;
  });
  const lines = [];
  for (const item of measured.contrast ?? []) {
    lines.push(`visual: contrast ${item.ratio} below 4.5: ${item.text}`);
  }
  for (const image of measured.images ?? []) lines.push(`visual: ${image} missing alt`);
  for (const error of measured.exceptions ?? []) lines.push(`visual: uncaught exception: ${error}`);
  return { ok: lines.length === 0, lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  try {
    const result = await visualCheck(root);
    if (!result.ok) {
      for (const line of result.lines) console.error(line);
      process.exit(1);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
