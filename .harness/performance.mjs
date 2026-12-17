import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unignoredNodeModules } from "./check.mjs";
import { interact } from "./interact.mjs";
import { detectSurface, withSurface } from "./surface.mjs";

function invalid(key) {
  return `performance: ${key} is missing or invalid`;
}

function readBudget(root) {
  const file = path.join(root, "design", "budget.json");
  if (!fs.existsSync(file)) return { error: "performance: missing design/budget.json" };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { error: "performance: budget.json is not valid JSON" };
  }
  const lines = [];
  for (const key of ["maxDomNodes", "maxHtmlBytes", "maxLcpMs", "maxTbtMs"]) {
    if (!Number.isInteger(data[key]) || data[key] < 1) lines.push(invalid(key));
  }
  if (typeof data.maxCls !== "number" || Number.isNaN(data.maxCls) || data.maxCls < 0) lines.push(invalid("maxCls"));
  if (lines.length) return { error: lines };
  return { budget: data };
}

export async function performanceCheck(root) {
  const resolved = path.resolve(root);
  const lines = unignoredNodeModules(resolved).map((rel) => `performance: ${rel} is not gitignored`);
  if (detectSurface(resolved).kind === "none") {
    return { ok: lines.length === 0, status: lines.length === 0 ? "not-applicable" : "fail", lines };
  }
  const { budget, error } = readBudget(resolved);
  if (error) return { ok: false, status: "fail", lines: [...lines, ...(Array.isArray(error) ? error : [error])] };
  let metrics;
  await withSurface(resolved, async (page) => {
    const painted = await page.evaluate(`new Promise((resolve) => {
      const started = performance.now();
      const tick = () => {
        const perf = globalThis.__harnessPerf;
        if ((perf && perf.lcp > 0) || performance.now() - started > 1000) resolve(perf ?? null);
        else requestAnimationFrame(tick);
      };
      document.fonts.ready.then(() => requestAnimationFrame(tick));
    })`);
    await interact(page);
    const after = await page.evaluate("globalThis.__harnessPerf");
    const dom = await page.evaluate(
      "({ nodes: document.getElementsByTagName('*').length, bytes: document.documentElement.outerHTML.length })",
    );
    metrics = {
      lcpMs: Number(painted?.lcp),
      cls: Number(after?.cls),
      tbtMs: Number(after?.tbt),
      domNodes: dom?.nodes,
      htmlBytes: dom?.bytes,
      lcpError: painted?.lcpError ?? after?.clsError ?? after?.tbtError ?? null,
    };
  });
  if (!metrics || metrics.lcpError || !(metrics.lcpMs > 0)) lines.push("performance: LCP was not measured");
  else if (metrics.lcpMs > budget.maxLcpMs) lines.push(`performance: LCP ${Math.round(metrics.lcpMs)}ms exceeds ${budget.maxLcpMs}`);
  if (metrics && Number.isFinite(metrics.cls) && metrics.cls > budget.maxCls) {
    lines.push(`performance: CLS ${metrics.cls} exceeds ${budget.maxCls}`);
  }
  if (metrics && Number.isFinite(metrics.tbtMs) && metrics.tbtMs > budget.maxTbtMs) {
    lines.push(`performance: TBT ${Math.round(metrics.tbtMs)}ms exceeds ${budget.maxTbtMs}`);
  }
  if (metrics && metrics.domNodes > budget.maxDomNodes) {
    lines.push(`performance: ${metrics.domNodes} DOM nodes exceeds ${budget.maxDomNodes}`);
  }
  if (metrics && metrics.htmlBytes > budget.maxHtmlBytes) {
    lines.push(`performance: ${metrics.htmlBytes} HTML bytes exceeds ${budget.maxHtmlBytes}`);
  }
  const reported = metrics
    ? {
        lcpMs: Math.round(metrics.lcpMs),
        cls: Number(metrics.cls.toFixed(4)),
        tbtMs: Math.round(metrics.tbtMs),
        domNodes: metrics.domNodes,
        htmlBytes: metrics.htmlBytes,
      }
    : undefined;
  return { ok: lines.length === 0, status: lines.length === 0 ? "pass" : "fail", lines, metrics: reported };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  try {
    const result = await performanceCheck(root);
    if (result.metrics) {
      console.log(`lcpMs=${result.metrics.lcpMs}`);
      console.log(`cls=${result.metrics.cls}`);
      console.log(`tbtMs=${result.metrics.tbtMs}`);
      console.log(`domNodes=${result.metrics.domNodes}`);
      console.log(`htmlBytes=${result.metrics.htmlBytes}`);
    }
    if (!result.ok) {
      for (const line of result.lines) console.error(line);
      process.exit(1);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
