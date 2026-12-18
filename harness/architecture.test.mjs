import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;

function run(args, cwd) {
  return spawnSync(node, args, { cwd, encoding: "utf8", timeout: 30000 });
}

function copyProject(name) {
  const source = path.join(repo, "consumers", name);
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), `harness-${name}-`));
  fs.cpSync(source, dest, { recursive: true });
  return dest;
}

test("both consumers have no nested package or scheme import", () => {
  for (const name of ["field-notes", "kiln"]) {
    const result = run([".harness/architecture.mjs"], path.join(repo, "consumers", name));
    if (result.status !== 0) throw new Error(`${name} failed\n${result.stderr}`);
  }
});

test("a nested package.json fails", () => {
  const dir = copyProject("kiln");
  try {
    const nested = path.join(dir, "designs", "widget");
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, "package.json"), "{}\n");
    const failed = run([".harness/architecture.mjs"], dir);
    if (failed.status !== 1 || !failed.stderr.includes("nested package.json: designs/widget/package.json")) {
      throw new Error(`nested package was not detected\n${failed.stderr}`);
    }
    fs.mkdirSync(path.join(dir, "child"));
    fs.writeFileSync(path.join(dir, "child", "harness.lock"), "{}\n");
    fs.writeFileSync(path.join(dir, "child", "package.json"), "{}\n");
    const revealed = run([".harness/architecture.mjs"], dir);
    if (!revealed.stderr.includes("designs/widget/package.json") || !revealed.stderr.includes("child/package.json")) {
      throw new Error(`invalid lock concealed a package\n${revealed.stderr}`);
    }
    fs.rmSync(path.join(dir, "child"), { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, "child"));
    const adopted = run([path.join(repo, "harness", "adopt.mjs"), path.join(dir, "child")], repo);
    if (adopted.status !== 0) throw new Error(adopted.stderr);
    fs.writeFileSync(path.join(dir, "child", "package.json"), "{}\n");
    const separate = run([".harness/architecture.mjs"], dir);
    if (separate.stderr.includes("child/package.json") || !separate.stderr.includes("designs/widget/package.json")) {
      throw new Error(`valid project boundary was not kept\n${separate.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a scheme import and a reference import fail", () => {
  const dir = copyProject("field-notes");
  try {
    const scheme = ["f", "i", "g", "m", "a"].join("");
    fs.writeFileSync(path.join(dir, "src", "mark.js"), `import mark from "${scheme}:asset/mark";\n`);
    fs.writeFileSync(
      path.join(dir, "src", "view.js"),
      `import mark from "../${"design"}/references/mark.js";\n`,
    );
    const failed = run([".harness/architecture.mjs"], dir);
    if (failed.status !== 1) throw new Error(`status ${failed.status}\n${failed.stderr}`);
    if (!failed.stderr.includes(`scheme import in src/mark.js: ${scheme}`)) {
      throw new Error(`scheme import was not detected\n${failed.stderr}`);
    }
    const reference = ["design", "references"].join("/");
    if (!failed.stderr.includes(`src imports ${reference}: src/view.js`)) {
      throw new Error(`reference import was not detected\n${failed.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
