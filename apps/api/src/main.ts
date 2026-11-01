import { readConfig } from "./composition/config";
import { composeWithFakes } from "./composition/fakes";
import { composeWithPostgres } from "./composition/postgres";
import { buildServer } from "./http/server";

const config = readConfig(process.env);

const server = buildServer(
  config.adapters === "fakes" ? composeWithFakes() : await composeWithPostgres(config),
  config.trustedProxies === undefined ? {} : { trustedProxies: config.trustedProxies },
);
await server.listen({ host: config.host, port: config.port });
console.log(`Kin API (${config.adapters}) listening on ${config.host}:${config.port}`);
