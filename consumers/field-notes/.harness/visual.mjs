import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { interact } from "./interact.mjs";
import { detectSurface, withSurface } from "./surface.mjs";

const MAX_DIFF_RATIO = 0.005;
const AXE = `(() => {
  if (!globalThis.axe) return null;
  return axe.run(document, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    resultTypes: ["violations"],
  }).then((result) => result.violations.map((item) => ({
    id: item.id,
    target: item.nodes.slice(0, 3).map((node) => String(node.target)),
  })));
})()`;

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

const COMPARE = `async (current, previous) => {
  const decode = async (b64) => {
    const blob = await (await fetch("data:image/png;base64," + b64)).blob();
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bmp, 0, 0);
    return ctx.getImageData(0, 0, bmp.width, bmp.height);
  };
  const left = await decode(current);
  const right = await decode(previous);
  if (left.width !== right.width || left.height !== right.height) return { mismatch: "size" };
  let diff = 0;
  let drift = 0;
  const total = left.width * left.height;
  for (let i = 0; i < left.data.length; i += 4) {
    const red = Math.abs(left.data[i] - right.data[i]);
    const green = Math.abs(left.data[i + 1] - right.data[i + 1]);
    const blue = Math.abs(left.data[i + 2] - right.data[i + 2]);
    drift += red + green + blue;
    if (red > 24 || green > 24 || blue > 24) diff += 1;
  }
  return { diff, total, ratio: total ? diff / total : 0, mean: total ? drift / (total * 3) : 0 };
}`;

export async function visualCheck(root, options = {}) {
  if (detectSurface(root).kind === "none") return { ok: true, status: "not-applicable", lines: [] };
  const axePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "vendor", "axe.min.js");
  if (!fs.existsSync(axePath)) return { ok: false, status: "fail", lines: ["visual: axe-core is missing"] };
  const axeSource = fs.readFileSync(axePath, "utf8");
  const lines = [];
  let shot;
  await withSurface(root, async (page) => {
    lines.push(...(await interact(page)));
    const measured = await page.evaluate(MEASURE);
    for (const item of measured?.contrast ?? []) lines.push(`visual: contrast ${item.ratio} below 4.5: ${item.text}`);
    for (const image of measured?.images ?? []) lines.push(`visual: ${image} missing alt`);
    for (const error of page.exceptions) lines.push(`visual: uncaught exception: ${error}`);
    await page.evaluate(axeSource);
    const violations = await page.evaluate(AXE);
    if (!violations) lines.push("visual: axe-core did not load");
    else for (const item of violations) lines.push(`visual: axe ${item.id} ${item.target.join(" ")}`);
    shot = await page.screenshot();
    const baseline = path.join(path.resolve(root), "design", "baseline.png");
    if (!options.record && fs.existsSync(baseline)) {
      const compared = await page.evaluate(COMPARE, shot.toString("base64"), fs.readFileSync(baseline).toString("base64"));
      if (!compared) lines.push("visual: screenshot comparison did not run");
      else if (compared.mismatch) lines.push(`visual: baseline ${compared.mismatch}`);
      else if (compared.ratio > MAX_DIFF_RATIO || compared.mean > 2) {
        lines.push(`visual: screenshot differs from design/baseline.png (${compared.ratio.toFixed(4)}, mean ${compared.mean.toFixed(2)})`);
      }
    } else if (!options.record) lines.push("visual: missing design/baseline.png");
  });
  if (options.record) {
    if (!shot) lines.push("visual: screenshot was not captured");
    else {
      const baseline = path.join(path.resolve(root), "design", "baseline.png");
      fs.mkdirSync(path.dirname(baseline), { recursive: true });
      fs.writeFileSync(baseline, shot);
      lines.push("visual: recorded design/baseline.png");
    }
  }
  return { ok: lines.length === 0, status: lines.length === 0 ? "pass" : "fail", lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const record = process.argv.includes("--record");
  const args = process.argv.slice(2).filter((arg) => arg !== "--record");
  const root = args[0] ? path.resolve(args[0]) : process.cwd();
  if (record) console.log("qualification: incomplete");
  try {
    const result = await visualCheck(root, { record });
    if (!result.ok) {
      for (const line of result.lines) console.error(line);
      process.exit(1);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
