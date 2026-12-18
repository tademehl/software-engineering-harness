import fs from "node:fs";
import path from "node:path";

fs.unlinkSync(path.join(process.argv[2], "staged.txt"));
