import fs from "node:fs";
import path from "node:path";

const file = path.join(process.argv[2], "harbor.txt");
if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== "open\n") process.exit(1);
