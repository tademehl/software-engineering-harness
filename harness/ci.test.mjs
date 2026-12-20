import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ciCheck } from "./report.mjs";
import { runChecks } from "./run.mjs";

function git(args, cwd) {
  const result = spawnSync("git", ["-c", "user.email=harness@example.com", "-c", "user.name=harness", ...args], {
    cwd,
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`${args.join(" ")}\n${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

function repoWithRemote() {
  delete process.env.HARNESS_ON_INTEGRATION;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-ci-"));
  git(["init", "-b", "main"], dir);
  git(["remote", "add", "origin", "https://github.com/tademehl/software-engineering-harness.git"], dir);
  fs.writeFileSync(path.join(dir, "README.md"), "ci\n");
  git(["add", "README.md"], dir);
  git(["commit", "-m", "ci"], dir);
  return dir;
}

function withFakeGh(script, fn) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "harness-gh-"));
  const file = path.join(bin, "gh");
  fs.writeFileSync(file, script);
  fs.chmodSync(file, 0o755);
  const saved = {
    PATH: process.env.PATH,
    GITHUB_ACTIONS: process.env.GITHUB_ACTIONS,
    GITHUB_JOB: process.env.GITHUB_JOB,
    GITHUB_RUN_ID: process.env.GITHUB_RUN_ID,
    HARNESS_CI_WAIT_MS: process.env.HARNESS_CI_WAIT_MS,
    HARNESS_CI_POLL_MS: process.env.HARNESS_CI_POLL_MS,
    HARNESS_ON_INTEGRATION: process.env.HARNESS_ON_INTEGRATION,
  };
  process.env.PATH = `${bin}${path.delimiter}${saved.PATH}`;
  delete process.env.HARNESS_ON_INTEGRATION;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      fs.rmSync(bin, { recursive: true, force: true });
    });
}

test("an unpushed revision with no completed check fails closed", async () => {
  const dir = repoWithRemote();
  try {
    const unseen = await ciCheck(dir);
    if (unseen.ok || unseen.status !== "fail" || !unseen.lines.some((line) => line.includes("no completed run"))) {
      throw new Error(JSON.stringify(unseen));
    }
    if (unseen.status === "not-applicable" || unseen.status === "pass") {
      throw new Error("missing CI counted as a completed check");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a completed early check does not pass while a sibling is still running", async () => {
  const dir = repoWithRemote();
  try {
    await withFakeGh(
      `#!/usr/bin/env node
process.stdout.write(JSON.stringify({
  total_count: 2,
  check_runs: [
    { name: "Vercel Preview Comments", status: "completed", conclusion: "success", details_url: "https://example.test/vercel" },
    { name: "Playwright smoke + visual", status: "in_progress", conclusion: null, details_url: "https://example.test/playwright" }
  ]
}));
`,
      async () => {
        process.env.HARNESS_CI_WAIT_MS = "250";
        process.env.HARNESS_CI_POLL_MS = "50";
        const early = await ciCheck(dir);
        if (early.ok || early.status !== "fail" || !early.lines.some((line) => line.includes("Playwright smoke + visual"))) {
          throw new Error(`early sibling pass was accepted\n${JSON.stringify(early)}`);
        }
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("qualification waits until sibling checks finish", async () => {
  const dir = repoWithRemote();
  const stamp = path.join(dir, "polls");
  fs.writeFileSync(stamp, "0");
  try {
    await withFakeGh(
      `#!/usr/bin/env node
import fs from "node:fs";
const stamp = ${JSON.stringify(stamp)};
const n = Number(fs.readFileSync(stamp, "utf8")) + 1;
fs.writeFileSync(stamp, String(n));
const playwright = n < 2
  ? { name: "Playwright smoke + visual", status: "in_progress", conclusion: null, details_url: "https://example.test/playwright" }
  : { name: "Playwright smoke + visual", status: "completed", conclusion: "success", details_url: "https://example.test/playwright" };
process.stdout.write(JSON.stringify({
  total_count: 2,
  check_runs: [
    { name: "Build, invariants, integrity", status: "completed", conclusion: "success", details_url: "https://example.test/build" },
    playwright
  ]
}));
`,
      async () => {
        process.env.HARNESS_CI_WAIT_MS = "2000";
        process.env.HARNESS_CI_POLL_MS = "50";
        const waited = await ciCheck(dir);
        if (!waited.ok || waited.status !== "pass") throw new Error(JSON.stringify(waited));
        if (!waited.lines.some((line) => line.includes("Playwright smoke + visual success"))) {
          throw new Error(waited.lines.join("\n"));
        }
        if (Number(fs.readFileSync(stamp, "utf8")) < 2) throw new Error("CI did not wait for the sibling job");
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the current qualification job is not treated as a finished sibling", async () => {
  const dir = repoWithRemote();
  try {
    await withFakeGh(
      `#!/usr/bin/env node
process.stdout.write(JSON.stringify({
  total_count: 1,
  check_runs: [
    { name: "check", status: "in_progress", conclusion: null, details_url: "https://github.com/tademehl/software-engineering-harness/actions/runs/99/job/1" }
  ]
}));
`,
      async () => {
        process.env.GITHUB_ACTIONS = "true";
        process.env.GITHUB_RUN_ID = "99";
        process.env.HARNESS_CI_WAIT_MS = "0";
        const current = await ciCheck(dir);
        if (!current.ok || current.status !== "pass") throw new Error(JSON.stringify(current));
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("two in-progress qualification checks on one SHA do not wait on each other", async () => {
  const dir = repoWithRemote();
  try {
    await withFakeGh(
      `#!/usr/bin/env node
process.stdout.write(JSON.stringify({
  total_count: 2,
  check_runs: [
    { name: "check", status: "in_progress", conclusion: null, details_url: "https://github.com/tademehl/software-engineering-harness/actions/runs/99/job/1" },
    { name: "check", status: "in_progress", conclusion: null, details_url: "https://github.com/tademehl/software-engineering-harness/actions/runs/100/job/2" }
  ]
}));
`,
      async () => {
        process.env.GITHUB_ACTIONS = "true";
        process.env.GITHUB_JOB = "check";
        process.env.GITHUB_RUN_ID = "99";
        process.env.HARNESS_CI_WAIT_MS = "250";
        process.env.HARNESS_CI_POLL_MS = "50";
        const started = Date.now();
        const paired = await ciCheck(dir);
        if (!paired.ok || paired.status !== "pass") {
          throw new Error(`qualification waited on the other check job\n${JSON.stringify(paired)}`);
        }
        if (Date.now() - started > 200) {
          throw new Error(`qualification waited ${Date.now() - started}ms on the other check job`);
        }
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a qualification check still waits for a sibling that is not qualification", async () => {
  const dir = repoWithRemote();
  try {
    await withFakeGh(
      `#!/usr/bin/env node
process.stdout.write(JSON.stringify({
  total_count: 3,
  check_runs: [
    { name: "check", status: "in_progress", conclusion: null, details_url: "https://github.com/tademehl/software-engineering-harness/actions/runs/99/job/1" },
    { name: "check", status: "in_progress", conclusion: null, details_url: "https://github.com/tademehl/software-engineering-harness/actions/runs/100/job/2" },
    { name: "Playwright smoke + visual", status: "in_progress", conclusion: null, details_url: "https://example.test/playwright" }
  ]
}));
`,
      async () => {
        process.env.GITHUB_ACTIONS = "true";
        process.env.GITHUB_JOB = "check";
        process.env.GITHUB_RUN_ID = "99";
        process.env.HARNESS_CI_WAIT_MS = "250";
        process.env.HARNESS_CI_POLL_MS = "50";
        const pending = await ciCheck(dir);
        if (pending.ok || pending.status !== "fail" || !pending.lines.some((line) => line.includes("Playwright smoke + visual"))) {
          throw new Error(`qualification ignored a non-qualification sibling\n${JSON.stringify(pending)}`);
        }
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a qualification check still fails when a non-qualification sibling fails", async () => {
  const dir = repoWithRemote();
  try {
    await withFakeGh(
      `#!/usr/bin/env node
process.stdout.write(JSON.stringify({
  total_count: 3,
  check_runs: [
    { name: "check", status: "in_progress", conclusion: null, details_url: "https://github.com/tademehl/software-engineering-harness/actions/runs/99/job/1" },
    { name: "check", status: "in_progress", conclusion: null, details_url: "https://github.com/tademehl/software-engineering-harness/actions/runs/100/job/2" },
    { name: "Playwright smoke + visual", status: "completed", conclusion: "failure", details_url: "https://example.test/playwright" }
  ]
}));
`,
      async () => {
        process.env.GITHUB_ACTIONS = "true";
        process.env.GITHUB_JOB = "check";
        process.env.GITHUB_RUN_ID = "99";
        process.env.HARNESS_CI_WAIT_MS = "0";
        const failed = await ciCheck(dir);
        if (failed.ok || failed.status !== "fail" || !failed.lines.some((line) => line.includes("Playwright smoke + visual failure"))) {
          throw new Error(`failed sibling was accepted\n${JSON.stringify(failed)}`);
        }
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a local merge revision is not recorded as a completed check", async () => {
  const dir = repoWithRemote();
  try {
    git(["checkout", "-b", "evidence"], dir);
    fs.writeFileSync(path.join(dir, "notes.txt"), "branch\n");
    git(["add", "notes.txt"], dir);
    git(["commit", "-m", "evidence"], dir);
    const source = git(["rev-parse", "HEAD"], dir);
    git(["checkout", "main"], dir);
    git(["merge", "--no-ff", "evidence", "-m", "Merge branch 'evidence'"], dir);
    const merge = git(["rev-parse", "HEAD"], dir);
    await withFakeGh(
      `#!/usr/bin/env node
const url = process.argv.slice(2).join(" ");
if (url.includes(${JSON.stringify(merge)})) {
  process.stderr.write("No commit found for SHA");
  process.exit(1);
}
process.stdout.write(JSON.stringify({
  total_count: 1,
  check_runs: [
    { name: "check", status: "completed", conclusion: "success", details_url: "https://example.test/check" }
  ]
}));
`,
      async () => {
        process.env.HARNESS_ON_INTEGRATION = "1";
        const merged = await ciCheck(dir);
        if (!merged.ok || merged.status !== "pass") throw new Error(JSON.stringify(merged));
        if (!merged.lines.some((line) => line.includes(`not a completed check for ${merge}`))) {
          throw new Error(merged.lines.join("\n"));
        }
        if (!merged.lines.some((line) => line.includes(`source revision ${source}`))) {
          throw new Error(merged.lines.join("\n"));
        }
        if (merged.status === "not-applicable") throw new Error("merge revision CI was recorded as not-applicable");
      },
    );
  } finally {
    delete process.env.HARNESS_ON_INTEGRATION;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a not-applicable CI line is not a qualification pass", async () => {
  const source = fs.readFileSync(new URL("./run.mjs", import.meta.url), "utf8");
  if (!source.includes('status === "not-applicable"') || !source.includes("not-applicable is not a qualification pass")) {
    throw new Error("runChecks still treats a not-applicable CI line as qualification ok");
  }
  const dir = repoWithRemote();
  try {
    const result = await runChecks(dir);
    if (result.ok || result.checks.ci?.status !== "fail") {
      throw new Error(JSON.stringify(result.checks.ci));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runChecks fails when CI has no completed run", async () => {
  const dir = repoWithRemote();
  try {
    const result = await runChecks(dir);
    if (result.ok || result.checks.ci?.status !== "fail") {
      throw new Error(JSON.stringify(result.checks.ci));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
