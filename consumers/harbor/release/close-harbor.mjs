import fs from "node:fs";
import path from "node:path";

fs.rmSync(path.join(process.argv[2], "harbor.txt"), { force: true });
