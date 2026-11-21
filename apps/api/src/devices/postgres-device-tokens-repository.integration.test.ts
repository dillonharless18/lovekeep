import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { describeDeviceTokensRepository } from "./device-tokens-repository.shared-suite";
import { makePostgresDeviceTokensRepository } from "./postgres-device-tokens-repository";

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  db = connectDatabase(container.getConnectionUri());
  await migrateToLatest(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

describeDeviceTokensRepository("Postgres", async (households) => {
  await db.deleteFrom("households").execute();
  const householdsRepository = makePostgresHouseholdsRepository(db);
  for (const household of households) {
    const created = await householdsRepository.create(household);
    if (!created.ok) throw new Error(created.error);
  }
  return {
    repository: makePostgresDeviceTokensRepository(db),
    deleteHousehold: (household) => householdsRepository.deleteHousehold(household.id),
  };
});
