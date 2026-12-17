import fs from "node:fs";
import path from "node:path";

fs.writeFileSync(path.join(process.argv[2], "relay.txt"), "open\n");
