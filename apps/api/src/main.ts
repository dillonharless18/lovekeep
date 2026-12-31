import type { AddressInfo } from "node:net";
import { originOnPort, readConfig } from "./composition/config";
import { composeWithFakes } from "./composition/fakes";
import { composeWithPostgres } from "./composition/postgres";
import { reminderDispatchOf } from "./composition/reminder-dispatch";
import { thisMachine } from "./composition/this-machine";
import { buildServer } from "./http/server";
import { errorNameOf } from "./logging/error-name";
import { startDispatchingReminders } from "./reminders/dispatch-timer";
import { shutdownPlan } from "./shutdown/core";
import { shutDown } from "./shutdown/shell";

const config = readConfig(process.env, thisMachine);

const listeningPort = () => (server.server.address() as AddressInfo).port;

const composition =
  config.adapters === "fakes"
    ? composeWithFakes({ audioSlotOrigin: () => originOnPort(config.audioUploadOrigin, listeningPort()) })
    : await composeWithPostgres(config);
const server = buildServer(composition, {
  callerAddressSource: config.callerAddressSource,
  extraRoutes: composition.extraRoutes,
  requestTimeoutMs: composition.requestTimeoutMs,
});
await server.listen({ host: config.host, port: config.port });
const stopDispatching =
  composition.dispatchesRemindersInProcess
    ? startDispatchingReminders(composition.reminders, reminderDispatchOf(composition))
    : async () => {};
const stop = async () => {
  console.log(`Stop signal received. Answering requests for ${config.shutdownDrainSeconds} more seconds, then closing`);
  await shutDown(shutdownPlan({ drainSeconds: config.shutdownDrainSeconds }), {
    stopTimers: stopDispatching,
    closeServer: () => server.close(),
    reportFailure: (error) => console.error(`Stopping the timers failed: ${errorNameOf(error)}`),
  });
  process.exit(0);
};
let stopping: Promise<void> | undefined;
process.on("SIGTERM", () => {
  stopping ??= stop();
});
console.log(`Lovekeep API (${config.adapters}) listening on ${config.host}:${listeningPort()}`);
