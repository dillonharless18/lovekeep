import { readConfig } from "./composition/config";
import { composeWithFakes } from "./composition/fakes";
import { composeWithPostgres } from "./composition/postgres";
import { buildServer } from "./http/server";
import { startDispatchingReminders } from "./reminders/dispatch-timer";

const config = readConfig(process.env);

const composition = config.adapters === "fakes" ? composeWithFakes() : await composeWithPostgres(config);
const server = buildServer(
  composition,
  config.trustedProxies === undefined ? {} : { trustedProxies: config.trustedProxies },
);
await server.listen({ host: config.host, port: config.port });
const stopDispatching = startDispatchingReminders(composition.reminders);
process.once("SIGTERM", async () => {
  await stopDispatching();
  await server.close();
  process.exit(0);
});
console.log(`Kin API (${config.adapters}) listening on ${config.host}:${config.port}`);
