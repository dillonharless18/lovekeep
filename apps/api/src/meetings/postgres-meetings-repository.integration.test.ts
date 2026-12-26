import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { MeetingId } from "@kin/shared";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { storeHouseholds } from "../testing/postgres-households";
import { meetingsExportSection, meetingsOwnerSubject } from "./household-data-subject";
import { recordingVersion } from "../testing/recording";
import { describeMeetingsRepository } from "./meetings-repository.shared-suite";
import type { MeetingsRepository } from "./ports";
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
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  return makePostgresMeetingsRepository(db);
});

const threeHoursIn = new Date("2026-11-20T20:00:00Z");
const meetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");

it.each([
  {
    write: "an upload slot opening",
    writing: (meetings: MeetingsRepository) => meetings.openUploadSlot(alexAndSam.id, meetingId, new Date(threeHoursIn.getTime() + 60_000)),
    left: "in-progress",
  },
  {
    write: "an upload's confirm",
    writing: (meetings: MeetingsRepository) => meetings.markUploaded(alexAndSam.id, meetingId, recordingVersion),
    left: "uploaded",
  },
])("ends no Meeting when $write commits while the ending waits for it", async ({ writing, left }) => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const meetings = makePostgresMeetingsRepository(db);
  await meetings.add({ id: meetingId, householdId: alexAndSam.id, status: "in-progress", startedAt: new Date("2026-11-20T17:00:00Z") });
  const waitingOnALock = async () =>
    (await sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`.execute(db)).rows.length;

  const { ending } = await db.transaction().execute(async (transaction) => {
    expect((await writing(makePostgresMeetingsRepository(transaction))).ok).toBe(true);
    const ending = meetings.end(alexAndSam.id, meetingId, threeHoursIn);
    await expect.poll(waitingOnALock).toBe(1);
    return { ending };
  });

  expect(await ending).toEqual({ ok: false, error: "not-endable" });
  expect((await meetings.find(alexAndSam.id, meetingId))?.status).toBe(left);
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
