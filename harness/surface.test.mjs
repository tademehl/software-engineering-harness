import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isolateProject, repositoryEnv, surfaceEnv } from "./surface.mjs";

const surfaceModule = path.join(path.dirname(fileURLToPath(import.meta.url)), "surface.mjs");

test("surface builds prefer repository configuration, then job configuration", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-env-"));
  const saved = process.env.HARNESS_SURFACE_MARK;
  try {
    fs.writeFileSync(path.join(dir, ".env"), "HARNESS_SURFACE_MARK=from-repo\n");
    fs.writeFileSync(path.join(dir, ".env.local"), "HARNESS_SURFACE_MARK=from-local\n");
    if (repositoryEnv(dir).HARNESS_SURFACE_MARK !== "from-local") {
      throw new Error(JSON.stringify(repositoryEnv(dir)));
    }
    delete process.env.HARNESS_SURFACE_MARK;
    if (surfaceEnv(dir).HARNESS_SURFACE_MARK !== "from-local") {
      throw new Error("repository configuration was ignored");
    }
    process.env.HARNESS_SURFACE_MARK = "from-job";
    if (surfaceEnv(dir).HARNESS_SURFACE_MARK !== "from-job") {
      throw new Error("job configuration did not override the repository");
    }
  } finally {
    if (saved === undefined) delete process.env.HARNESS_SURFACE_MARK;
    else process.env.HARNESS_SURFACE_MARK = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an isolated surface build copies repository env and does not use a live-site directory name", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-iso-"));
  try {
    fs.writeFileSync(path.join(dir, "package.json"), `${JSON.stringify({ dependencies: { next: "16.5.3" } }, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, ".env.production.local"), "HARNESS_SURFACE_MARK=from-repo\n");
    const dest = isolateProject(dir);
    try {
      if (path.basename(dest).startsWith("harness-surface-")) {
        throw new Error(`isolated build still uses the live-site directory name: ${dest}`);
      }
      if (!path.basename(dest).startsWith("harness-build-")) {
        throw new Error(`isolated build directory is ${dest}`);
      }
      const copied = fs.readFileSync(path.join(dest, ".env.production.local"), "utf8");
      if (!copied.includes("HARNESS_SURFACE_MARK=from-repo")) throw new Error(copied);
    } finally {
      fs.rmSync(dest, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a Next surface build reads repository configuration instead of fetching a live site", { timeout: 60000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-next-"));
  const log = path.join(dir, "fetch.log");
  try {
    fs.writeFileSync(
      path.join(dir, "package.json"),
      `${JSON.stringify({ dependencies: { next: "16.5.3" } }, null, 2)}\n`,
    );
    fs.writeFileSync(path.join(dir, ".env"), "HARNESS_SURFACE_MARK=from-repo\nPUBLIC_CONFIG_SOURCE=repository\n");
    const binDir = path.join(dir, "node_modules", "next", "dist", "bin");
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(
      path.join(binDir, "next"),
      `const fs = require("node:fs");
const http = require("node:http");
const cmd = process.argv[2];
const mark = process.env.HARNESS_SURFACE_MARK || "";
if (cmd === "build") {
  if (!mark) {
    fs.writeFileSync(${JSON.stringify(log)}, "fetched-live-site\\n");
    fetch("https://www.movinglandscapes.de").finally(() => process.exit(1));
    return;
  }
  fs.writeFileSync("build-env.txt", mark + "\\n");
  fs.mkdirSync(".next", { recursive: true });
  process.exit(0);
}
if (cmd === "start") {
  const port = Number(process.argv[process.argv.indexOf("-p") + 1]);
  http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<!doctype html><title>surface</title><p>ok</p>");
  }).listen(port, "127.0.0.1");
}
`,
    );
    const saved = process.env.HARNESS_SURFACE_MARK;
    delete process.env.HARNESS_SURFACE_MARK;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
      import { withSurface, closeSurfaces } from ${JSON.stringify(surfaceModule)};
      const result = await withSurface(${JSON.stringify(dir)}, async () => {});
      closeSurfaces();
      if (!result.applicable) throw new Error("surface was not applicable");
    `], { cwd: dir, encoding: "utf8", timeout: 30000, env: { ...process.env } });
    if (saved === undefined) delete process.env.HARNESS_SURFACE_MARK;
    else process.env.HARNESS_SURFACE_MARK = saved;
    if (result.status !== 0) throw new Error(`${result.stderr}\n${result.stdout}`);
    if (fs.existsSync(log)) throw new Error("surface build fetched a live site");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
