import fs from "node:fs";
import path from "node:path";

const text = fs.readFileSync(path.join(process.argv[2], "note.txt"), "utf8");
if (text !== "A local note.\n") process.exit(1);
