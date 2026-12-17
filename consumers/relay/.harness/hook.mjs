import fs from "node:fs";
import { runChecks } from "./run.mjs";

const raw = fs.readFileSync(0, "utf8");
let input = {};
if (raw.trim()) input = JSON.parse(raw);
if (input.status && input.status !== "completed") {
  process.stdout.write("{}\n");
  process.exit(0);
}

let result;
try {
  result = await runChecks(process.cwd());
} catch (error) {
  result = { ok: false, lines: [error.message] };
}

if (result.ok) {
  process.stdout.write("{}\n");
  process.exit(0);
}

process.stdout.write(
  `${JSON.stringify({
    followup_message: `Harness checks failed: ${result.lines.join("; ")}.`,
  })}\n`,
);
