import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { remindersExportSection, remindersOwnerSubject } from "./household-data-subject";
import { makePostgresRemindersRepository } from "./postgres-reminders-repository";
import { alexAndSamsId, describeRemindersRepository, jordanAndRileysId } from "./reminders-repository.shared-suite";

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

describeRemindersRepository("Postgres", async () => {
  await db.deleteFrom("households").execute();
  await db
    .insertInto("households")
    .values([
      { id: alexAndSamsId, language: "en" },
      { id: jordanAndRileysId, language: "en" },
    ])
    .execute();
  return makePostgresRemindersRepository(db);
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
