import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { openPage } from "./browser.mjs";

const cache = new Map();

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const ENV_FILES = [".env", ".env.production", ".env.local", ".env.production.local"];

export function parseEnvFile(text) {
  const values = {};
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function repositoryEnv(root) {
  const resolved = path.resolve(root);
  const values = {};
  for (const name of ENV_FILES) {
    const file = path.join(resolved, name);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
    Object.assign(values, parseEnvFile(fs.readFileSync(file, "utf8")));
  }
  return values;
}

export function surfaceEnv(root) {
  return { ...repositoryEnv(root), ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
}

function copyRepositoryEnv(source, dest) {
  for (const name of ENV_FILES) {
    const from = path.join(source, name);
    if (!fs.existsSync(from) || !fs.statSync(from).isFile()) continue;
    fs.copyFileSync(from, path.join(dest, name));
  }
}

function runNode(root, args, envRoot) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    timeout: 180000,
    env: surfaceEnv(envRoot ?? root),
  });
  if (result.status !== 0) {
    const detail = `${result.stderr ?? ""}\n${result.stdout ?? ""}`.trim().split(/\r?\n/).slice(-30).join("\n");
    throw new Error(`build failed\n${detail}`);
  }
}

export function detectSurface(root) {
  const resolved = path.resolve(root);
  const pkgPath = path.join(resolved, "package.json");
  let deps = {};
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  }
  if (deps.next) return { kind: "next" };
  if (deps.vite) return { kind: "vite" };
  if (fs.existsSync(path.join(resolved, "src", "index.html"))) return { kind: "static", urlPath: "/src/index.html" };
  if (fs.existsSync(path.join(resolved, "index.html"))) return { kind: "static", urlPath: "/index.html" };
  return { kind: "none" };
}

export function isolateProject(root) {
  const resolved = path.resolve(root);
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "harness-build-"));
  fs.cpSync(resolved, dest, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(resolved, src);
      if (rel === "") return true;
      const top = rel.split(path.sep)[0];
      return top !== "node_modules" && top !== ".git" && top !== ".next" && top !== "dist" && top !== "build";
    },
  });
  const modules = path.join(resolved, "node_modules");
  if (fs.existsSync(modules)) {
    const linked = spawnSync("cp", ["-al", modules, path.join(dest, "node_modules")], { encoding: "utf8" });
    if (linked.status !== 0) fs.cpSync(modules, path.join(dest, "node_modules"), { recursive: true });
  }
  copyRepositoryEnv(resolved, dest);
  return dest;
}

function viteOutDir(root) {
  for (const name of ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"]) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    const match = fs.readFileSync(file, "utf8").match(/outDir\s*:\s*["']([^"']+)["']/);
    if (!match) continue;
    if (path.isAbsolute(match[1]) || match[1].split(/[/\\]/).includes("..")) throw new Error("vite outDir escapes the project");
    return path.join(root, match[1]);
  }
  return path.join(root, "dist");
}

async function waitForUrl(url) {
  const started = Date.now();
  while (Date.now() - started < 30000) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok || response.status < 500) return;
    } catch {
      // The server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("next start did not become ready");
}

async function prepare(root) {
  if (cache.has(root)) return cache.get(root);
  const surface = detectSurface(root);
  if (surface.kind === "none") {
    const prepared = { kind: "none" };
    cache.set(root, prepared);
    return prepared;
  }
  if (surface.kind === "static") {
    const prepared = { kind: "static", serveRoot: root, urlPath: surface.urlPath };
    cache.set(root, prepared);
    return prepared;
  }
  const dest = isolateProject(root);
  const discard = () => fs.rmSync(dest, { recursive: true, force: true });
  if (surface.kind === "vite") {
    const bin = path.join(dest, "node_modules", "vite", "bin", "vite.js");
    if (!fs.existsSync(bin)) {
      discard();
      throw new Error("vite is not installed");
    }
    try {
      runNode(dest, [bin, "build"], root);
    } catch (error) {
      discard();
      throw error;
    }
    const outDir = viteOutDir(dest);
    if (!fs.existsSync(path.join(outDir, "index.html"))) {
      discard();
      throw new Error("vite build did not write index.html");
    }
    const prepared = { kind: "static", serveRoot: outDir, urlPath: "/index.html", close: discard };
    cache.set(root, prepared);
    return prepared;
  }
  const bin = path.join(dest, "node_modules", "next", "dist", "bin", "next");
  if (!fs.existsSync(bin)) {
    discard();
    throw new Error("next is not installed");
  }
  try {
    runNode(dest, [bin, "build"], root);
  } catch (error) {
    discard();
    throw error;
  }
  const port = await freePort();
  const child = spawn(process.execPath, [bin, "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: dest,
    stdio: "ignore",
    env: surfaceEnv(root),
  });
  child.unref();
  const url = `http://127.0.0.1:${port}/`;
  const close = () => {
    child.kill("SIGKILL");
    discard();
  };
  try {
    await waitForUrl(url);
  } catch (error) {
    close();
    throw error;
  }
  const prepared = { kind: "url", url, close };
  cache.set(root, prepared);
  return prepared;
}

export function closeSurfaces() {
  for (const prepared of cache.values()) {
    try {
      prepared.close?.();
    } catch {
      // The server may already have exited.
    }
  }
  cache.clear();
}

process.on("exit", () => {
  closeSurfaces();
});

export async function withSurface(root, fn) {
  const prepared = await prepare(path.resolve(root));
  if (prepared.kind === "none") return { applicable: false };
  if (prepared.kind === "static") {
    await openPage(root, fn, { serveRoot: prepared.serveRoot, urlPath: prepared.urlPath });
    return { applicable: true };
  }
  await openPage(root, fn, { url: prepared.url });
  return { applicable: true };
}
