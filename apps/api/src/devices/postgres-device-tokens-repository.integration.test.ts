import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { storeHouseholds } from "../testing/postgres-households";
import { describeDeviceTokensRepository } from "./device-tokens-repository.shared-suite";
import { devicesExportSection, devicesOwnerSubject } from "./household-data-subject";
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
  const householdsRepository = await storeHouseholds(db, households);
  return {
    repository: makePostgresDeviceTokensRepository(db),
    deleteHousehold: (household) => householdsRepository.deleteHousehold(household.id),
  };
});

describeHouseholdDataOwner(
  "Devices over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return devicesOwnerSubject({
      deviceTokensRepository: makePostgresDeviceTokensRepository(db),
      householdsRepository: makePostgresHouseholdsRepository(db),
    });
  },
  devicesExportSection,
);
