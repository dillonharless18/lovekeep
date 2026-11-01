import { composeWithFakes } from "./composition/fakes";
import { composeWithPostgres } from "./composition/postgres";
import { buildServer } from "./http/server";

const adapters = process.env.KIN_ADAPTERS ?? "fakes";
const port = Number(process.env.PORT ?? 3000);

const compose = async () => {
  if (adapters === "fakes") return composeWithFakes();
  if (adapters === "postgres") {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error("DATABASE_URL is required for postgres");
    // The app's bundle id, plus host.exp.Exponent to sign in from Expo Go.
    const appleAudiences = process.env.APPLE_AUDIENCES?.split(",").filter(Boolean);
    if (!appleAudiences?.length) {
      throw new Error("APPLE_AUDIENCES is required for postgres");
    }
    return composeWithPostgres({ databaseUrl, appleAudiences });
  }
  throw new Error(`Unknown KIN_ADAPTERS value: ${adapters}`);
};

const server = buildServer(await compose());
// 0.0.0.0 so a phone on the local network can reach the dev server.
await server.listen({ host: "0.0.0.0", port });
console.log(`Kin API (${adapters}) listening on port ${port}`);
