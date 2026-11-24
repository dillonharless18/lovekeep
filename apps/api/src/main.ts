import { networkInterfaces } from "node:os";
import { readConfig } from "./composition/config";
import { composeWithFakes } from "./composition/fakes";
import { composeWithPostgres } from "./composition/postgres";
import { buildServer } from "./http/server";
import { startDispatchingReminders } from "./reminders/dispatch-timer";

// Azure Container Apps sends SIGKILL 30 s after SIGTERM unless terminationGracePeriodSeconds says otherwise:
// https://learn.microsoft.com/en-us/azure/container-apps/application-lifecycle-management
const SHUTDOWN_DEADLINE_MS = 20_000;

const networkAddress = () =>
  Object.values(networkInterfaces())
    .flat()
    .find((address) => address?.family === "IPv4" && !address.internal)?.address;

const config = readConfig(process.env, { networkAddress });

const composition =
  config.adapters === "fakes"
    ? composeWithFakes({ audioUploadOrigin: config.audioUploadOrigin })
    : await composeWithPostgres(config);
const server = buildServer(composition, {
  ...(config.trustedProxies === undefined ? {} : { trustedProxies: config.trustedProxies }),
  fakeAudioUploads: composition.fakeAudioUploads,
});
await server.listen({ host: config.host, port: config.port });
const stopDispatching = startDispatchingReminders(composition.reminders, {
  scheduleBeforeEachDispatch: [
    { name: "remindBeforeNextMeetings", run: composition.scheduling.remindBeforeNextMeetings },
    { name: "topUpReminders", run: composition.importantDates.topUpReminders },
  ],
});
process.once("SIGTERM", async () => {
  await Promise.race([
    Promise.all([stopDispatching(), server.close()]),
    new Promise((resolve) => setTimeout(resolve, SHUTDOWN_DEADLINE_MS)),
  ]);
  process.exit(0);
});
console.log(`Kin API (${config.adapters}) listening on ${config.host}:${config.port}`);
