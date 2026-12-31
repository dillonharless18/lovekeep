import { networkInterfaces } from "node:os";
import type { Machine } from "./config";
import { externalIPv4Among } from "./network-address";

export const thisMachine: Machine = {
  networkAddress: () => externalIPv4Among(networkInterfaces()),
};
