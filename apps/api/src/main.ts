import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { originOnPort, readConfig } from "./composition/config";
import { composeWithFakes } from "./composition/fakes";
import { externalIPv4Among } from "./composition/network-address";
import { composeWithPostgres } from "./composition/postgres";
import { reminderDispatchOf } from "./composition/reminder-dispatch";
import { buildServer } from "./http/server";
import { startDispatchingReminders } from "./reminders/dispatch-timer";

const SHUTDOWN_DEADLINE_MS = 20_000;

const networkAddress = () => externalIPv4Among(networkInterfaces());

const config = readConfig(process.env, { networkAddress });

const listeningPort = () => (server.server.address() as AddressInfo).port;

const composition =
  config.adapters === "fakes"
    ? composeWithFakes({ audioSlotOrigin: () => originOnPort(config.audioUploadOrigin, listeningPort()) })
    : await composeWithPostgres(config);
const server = buildServer(composition, {
  ...(config.callerAddressHeader === undefined
    ? { trustedProxies: config.trustedProxies }
    : { callerAddressHeader: config.callerAddressHeader }),
  extraRoutes: composition.extraRoutes,
  requestTimeoutMs: composition.requestTimeoutMs,
});
await server.listen({ host: config.host, port: config.port });
const stopDispatching =
  composition.dispatchesRemindersInProcess
    ? startDispatchingReminders(composition.reminders, reminderDispatchOf(composition))
    : async () => {};
process.once("SIGTERM", async () => {
  await Promise.race([
    Promise.all([stopDispatching(), server.close()]),
    new Promise((resolve) => setTimeout(resolve, SHUTDOWN_DEADLINE_MS)),
  ]);
  process.exit(0);
});
console.log(`Lovekeep API (${config.adapters}) listening on ${config.host}:${listeningPort()}`);
