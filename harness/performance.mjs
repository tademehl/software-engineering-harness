import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openPage } from "./browser.mjs";

function nodeModulesLine(root) {
  if (!fs.existsSync(path.join(root, "node_modules"))) return null;
  const git = spawnSync("git", ["check-ignore", "-q", "--", "node_modules"], { cwd: root, encoding: "utf8" });
  if (git.status === 0) return null;
  if (git.status === 1) return "performance: node_modules is not gitignored";
  const ignore = path.join(root, ".gitignore");
  if (fs.existsSync(ignore)) {
    const lines = fs.readFileSync(ignore, "utf8").split(/\r?\n/).map((line) => line.trim());
    if (lines.includes("node_modules") || lines.includes("node_modules/") || lines.includes("/node_modules")) {
      return null;
    }
  }
  return "performance: node_modules is not gitignored";
}

function readBudget(root) {
  const file = path.join(root, "design", "budget.json");
  if (!fs.existsSync(file)) return { error: "performance: missing design/budget.json" };
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Number.isInteger(data.maxDomNodes) || data.maxDomNodes < 1) {
    return { error: "performance: maxDomNodes must be a positive integer" };
  }
  if (!Number.isInteger(data.maxHtmlBytes) || data.maxHtmlBytes < 1) {
    return { error: "performance: maxHtmlBytes must be a positive integer" };
  }
  return { budget: data };
}

export async function performanceCheck(root) {
  const resolved = path.resolve(root);
  const lines = [];
  const modules = nodeModulesLine(resolved);
  if (modules) lines.push(modules);
  if (!fs.existsSync(path.join(resolved, "src"))) return { ok: lines.length === 0, lines };
  const { budget, error } = readBudget(resolved);
  if (error) return { ok: false, lines: [...lines, error] };
  if (!fs.existsSync(path.join(resolved, "src", "index.html"))) {
    return { ok: false, lines: [...lines, "performance: missing src/index.html"] };
  }
  let measured;
  await openPage(resolved, async (page) => {
    await page.click('[data-check="reveal"]');
    measured = await page.evaluate(
      '({ nodes: document.getElementsByTagName("*").length, bytes: document.documentElement.outerHTML.length })',
    );
  });
  if (measured.nodes > budget.maxDomNodes) {
    lines.push(`performance: ${measured.nodes} DOM nodes exceeds ${budget.maxDomNodes}`);
  }
  if (measured.bytes > budget.maxHtmlBytes) {
    lines.push(`performance: ${measured.bytes} HTML bytes exceeds ${budget.maxHtmlBytes}`);
  }
  return { ok: lines.length === 0, lines };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  try {
    const result = await performanceCheck(root);
    if (!result.ok) {
      for (const line of result.lines) console.error(line);
      process.exit(1);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
