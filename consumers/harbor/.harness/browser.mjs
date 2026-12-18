import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

function chromeBin() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  for (const candidate of [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("browser: chrome was not found");
}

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

function contentType(file) {
  switch (path.extname(file)) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    default:
      return "application/octet-stream";
  }
}

function serve(root) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const file = path.resolve(root, rel);
    if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { "content-type": contentType(file) });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function waitJson(url) {
  const started = Date.now();
  let last = "browser: chrome did not open a debugging port";
  while (Date.now() - started < 10000) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
      last = `browser: debugging port returned ${response.status}`;
    } catch (error) {
      last = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(last);
}

function opened(ws) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("browser: debugging socket timed out")), 10000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("browser: debugging socket failed"));
    });
  });
}

function connect(ws) {
  let next = 0;
  const pending = new Map();
  const waiters = [];
  const failPending = (error) => {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };
  ws.addEventListener("close", () => failPending(new Error("browser: debugging socket closed")));
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result ?? {});
      return;
    }
    if (!message.method) return;
    for (let i = 0; i < waiters.length; i += 1) {
      if (waiters[i].method === message.method && waiters[i].sessionId === message.sessionId) {
        const waiter = waiters.splice(i, 1)[0];
        clearTimeout(waiter.timer);
        waiter.resolve(message);
        break;
      }
    }
  });
  return {
    ws,
    send(method, params = {}, sessionId) {
      const id = ++next;
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`browser: timed out during ${method}`));
        }, 20000);
        pending.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        ws.send(JSON.stringify(payload));
      });
    },
    wait(method, sessionId, timeout = 10000) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = waiters.findIndex((waiter) => waiter.timer === timer);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error(`browser: timed out waiting for ${method}`));
        }, timeout);
        waiters.push({ method, sessionId, resolve, timer });
      });
    },
  };
}

const PERF_INIT = `(() => {
  const perf = { lcp: 0, cls: 0, tbt: 0 };
  globalThis.__harnessPerf = perf;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) perf.lcp = entry.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch (error) {
    perf.lcpError = String(error);
  }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) perf.cls += entry.value;
    }).observe({ type: "layout-shift", buffered: true });
  } catch (error) {
    perf.clsError = String(error);
  }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const extra = entry.duration - 50;
        if (extra > 0) perf.tbt += extra;
      }
    }).observe({ type: "longtask", buffered: true });
  } catch (error) {
    perf.tbtError = String(error);
  }
})();`;

export async function openPage(root, fn, options = {}) {
  const resolved = path.resolve(root);
  const server = options.url ? null : await serve(options.serveRoot ?? resolved);
  const pageUrl = options.url ?? `http://127.0.0.1:${server.address().port}${options.urlPath ?? "/src/index.html"}`;
  const debugPort = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "harness-chrome-"));
  const chrome = spawn(
    chromeBin(),
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--force-device-scale-factor=1",
      "--font-render-hinting=none",
      "--disable-lcd-text",
      "--hide-scrollbars",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--remote-allow-origins=*",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore", detached: true },
  );
  let client;
  try {
    const version = await waitJson(`http://127.0.0.1:${debugPort}/json/version`);
    const socket = new WebSocket(version.webSocketDebuggerUrl);
    await opened(socket);
    client = connect(socket);
    const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
    const attached = await client.send("Target.attachToTarget", { targetId, flatten: true });
    const sessionId = attached.sessionId;
    const exceptions = [];
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.method !== "Runtime.exceptionThrown" || message.sessionId !== sessionId) return;
      const details = message.params?.exceptionDetails;
      exceptions.push(details?.exception?.description || details?.text || "unknown exception");
    });
    await client.send("Page.enable", {}, sessionId);
    await client.send("Runtime.enable", {}, sessionId);
    await client.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );
    await client.send("Page.addScriptToEvaluateOnNewDocument", { source: PERF_INIT }, sessionId);
    const loaded = client.wait("Page.loadEventFired", sessionId);
    await client.send("Page.navigate", { url: pageUrl }, sessionId);
    await loaded;
    const session = {
      exceptions,
      evaluate(expression, ...args) {
        const source = args.length === 0 ? expression : `(${expression})(${args.map((arg) => JSON.stringify(arg)).join(",")})`;
        return client
          .send("Runtime.evaluate", { expression: source, returnByValue: true, awaitPromise: true }, sessionId)
          .then((result) => {
            if (result.exceptionDetails) {
              throw new Error(result.exceptionDetails.text || "browser: evaluation failed");
            }
            return result.result?.value;
          });
      },
      async click(selector) {
        const point = await session.evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return null;
          const rect = el.getBoundingClientRect();
          if (!rect.width || !rect.height) return null;
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        })()`);
        if (!point) return false;
        await client.send(
          "Input.dispatchMouseEvent",
          { type: "mouseMoved", x: point.x, y: point.y },
          sessionId,
        );
        await client.send(
          "Input.dispatchMouseEvent",
          { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 },
          sessionId,
        );
        await client.send(
          "Input.dispatchMouseEvent",
          { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 },
          sessionId,
        );
        return true;
      },
      metrics() {
        return session.evaluate("globalThis.__harnessPerf");
      },
      async screenshot() {
        const shot = await client.send(
          "Page.captureScreenshot",
          { format: "png", captureBeyondViewport: false },
          sessionId,
        );
        return Buffer.from(shot.data, "base64");
      },
    };
    await fn(session);
  } finally {
    try {
      client?.ws.close();
    } catch {
      // The socket may already be closed.
    }
    try {
      process.kill(-chrome.pid, "SIGKILL");
    } catch {
      chrome.kill("SIGKILL");
    }
    if (chrome.exitCode === null && chrome.signalCode === null) {
      await Promise.race([
        new Promise((resolve) => chrome.once("exit", resolve)),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    }
    if (server) await new Promise((resolve) => server.close(resolve));
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        fs.rmSync(profile, { recursive: true, force: true });
        break;
      } catch (error) {
        if (attempt === 9) throw error;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }
}
