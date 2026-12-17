import fs from "node:fs";
import { check } from "./check.mjs";

const raw = fs.readFileSync(0, "utf8");
let input = {};
if (raw.trim()) input = JSON.parse(raw);
if (input.status && input.status !== "completed") {
  process.stdout.write("{}\n");
  process.exit(0);
}

let result;
try {
  result = check(process.cwd());
} catch (error) {
  result = { ok: false, lines: [error.message] };
}

if (result.ok) {
  process.stdout.write("{}\n");
  process.exit(0);
}

process.stdout.write(
  `${JSON.stringify({
    followup_message: `Design-slot check failed: ${result.lines.join("; ")}. Token files belong in design/. An intentional exception is an allow entry in design/exceptions.json with a path and an id.`,
  })}\n`,
);
