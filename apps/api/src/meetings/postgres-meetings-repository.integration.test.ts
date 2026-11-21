import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { meetingsExportSection, meetingsOwnerSubject } from "./household-data-subject";
import { alexAndSamsId, describeMeetingsRepository, jordanAndRileysId } from "./meetings-repository.shared-suite";
import { makePostgresMeetingsRepository } from "./postgres-meetings-repository";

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

describeMeetingsRepository("Postgres", async () => {
  await db.deleteFrom("households").execute();
  await db
    .insertInto("households")
    .values([
      { id: alexAndSamsId, language: "en", time_zone: "America/New_York" },
      { id: jordanAndRileysId, language: "en", time_zone: "America/New_York" },
    ])
    .execute();
  return makePostgresMeetingsRepository(db);
});

describeHouseholdDataOwner(
  "Meetings over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return meetingsOwnerSubject({
      meetingsRepository: makePostgresMeetingsRepository(db),
      householdsRepository: makePostgresHouseholdsRepository(db),
    });
  },
  meetingsExportSection,
);
