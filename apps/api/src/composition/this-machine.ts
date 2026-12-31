import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import type { Machine } from "./config";
import { externalIPv4Among } from "./network-address";

export const thisMachine: Machine = {
  networkAddress: () => externalIPv4Among(networkInterfaces()),
  readTextFile: (path) => readFileSync(path, "utf8"),
};
