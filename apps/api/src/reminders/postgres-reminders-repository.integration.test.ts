import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { storeHouseholds } from "../testing/postgres-households";
import { remindersExportSection, remindersOwnerSubject } from "./household-data-subject";
import { makePostgresRemindersRepository } from "./postgres-reminders-repository";
import { describeRemindersRepository } from "./reminders-repository.shared-suite";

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

describeRemindersRepository("Postgres", async (households) => {
  const householdsRepository = await storeHouseholds(db, households);
  return {
    repository: makePostgresRemindersRepository(db),
    deleteHousehold: (household) => householdsRepository.deleteHousehold(household.id),
  };
});

describeHouseholdDataOwner(
  "Reminders over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return remindersOwnerSubject({
      remindersRepository: makePostgresRemindersRepository(db),
      householdsRepository: makePostgresHouseholdsRepository(db),
    });
  },
  remindersExportSection,
);
