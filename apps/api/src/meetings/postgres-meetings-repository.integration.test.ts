import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { meetingsExportSection, meetingsOwnerSubject } from "./household-data-subject";
import { describeMeetingsRepository } from "./meetings-repository.shared-suite";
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
  await db.deleteFrom("meetings").execute();
  return makePostgresMeetingsRepository(db);
});

// Meetings' part in deleting and exporting a Household, over Postgres as the
// composition root wires it.
describeHouseholdDataOwner(
  "Meetings over Postgres",
  async () => {
    await db.deleteFrom("meetings").execute();
    return meetingsOwnerSubject(makePostgresMeetingsRepository(db));
  },
  meetingsExportSection,
);
