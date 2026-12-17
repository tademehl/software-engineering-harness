import fs from "node:fs";
import path from "node:path";

const text = fs.readFileSync(path.join(process.argv[2], "staged.txt"), "utf8");
if (text !== "software-engineering-harness\n") process.exit(1);
