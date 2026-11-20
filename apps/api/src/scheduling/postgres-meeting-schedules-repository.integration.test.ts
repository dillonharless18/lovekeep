import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { meetingScheduleExportSection, meetingScheduleOwnerSubject } from "./household-data-subject";
import { describeMeetingSchedulesRepository } from "./meeting-schedules-repository.shared-suite";
import { makePostgresMeetingSchedulesRepository } from "./postgres-meeting-schedules-repository";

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

describeMeetingSchedulesRepository("Postgres", async () => {
  await db.deleteFrom("meeting_schedules").execute();
  return makePostgresMeetingSchedulesRepository(db);
});

// The Meeting Schedule's part in deleting and exporting a Household, over
// Postgres as the composition root wires it.
describeHouseholdDataOwner(
  "Meeting Schedule over Postgres",
  async () => {
    await db.deleteFrom("meeting_schedules").execute();
    return meetingScheduleOwnerSubject(makePostgresMeetingSchedulesRepository(db));
  },
  meetingScheduleExportSection,
);
