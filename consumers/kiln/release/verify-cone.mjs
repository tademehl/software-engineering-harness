import fs from "node:fs";
import path from "node:path";

const text = fs.readFileSync(path.join(process.argv[2], "cone.txt"), "utf8");
if (text !== "06\n") process.exit(1);
