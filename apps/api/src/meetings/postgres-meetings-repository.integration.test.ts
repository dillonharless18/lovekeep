import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { MeetingId } from "@lovekeep/shared";
import { sql, type Kysely } from "kysely";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, alexIdentity, jordanAndRiley } from "../testing/households";
import { alexsPhoneId } from "../testing/phones";
import { storeHouseholds } from "../testing/postgres-households";
import { makeFakeWorkQueue } from "../work-queue/fake-work-queue";
import type { Job } from "../work-queue/job";
import { meetingsExportSection, meetingsOwnerSubject } from "./household-data-subject";
import { recording } from "../testing/recording";
import { describeMeetingsRepository } from "./meetings-repository.shared-suite";
import { describeOverlappingUploads } from "./overlapping-uploads.shared-suite";
import type { MeetingsRepository } from "./ports";
import { makePostgresMeetingsRepository } from "./postgres-meetings-repository";
import { makeMeetings } from "./shell";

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

const closedSlot = new Date("2026-11-20T19:15:00Z");

it.each([
  {
    write: "an upload slot opening",
    writing: (meetings: MeetingsRepository) =>
      meetings.changeUploadSlot(alexAndSam.id, meetingId, { heldNumber: 1, until: new Date(threeHoursIn.getTime() + 60_000), recordingNumber: 1 }),
    left: "in-progress",
  },
  {
    write: "an upload's confirm",
    writing: (meetings: MeetingsRepository) =>
      meetings.markUploaded(alexAndSam.id, meetingId, 1, []),
    left: "uploaded",
  },
])("ends no Meeting when $write commits while the ending waits for it", async ({ writing, left }) => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const meetings = makePostgresMeetingsRepository(db);
  await meetings.add({ id: meetingId, householdId: alexAndSam.id, status: "in-progress", startedAt: new Date("2026-11-20T17:00:00Z") });
  await meetings.changeUploadSlot(alexAndSam.id, meetingId, { heldNumber: 0, until: closedSlot, recordingNumber: 1 });
  const waitingOnALock = async () =>
    (await sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`.execute(db)).rows.length;

  const { written, ending } = await db.transaction().execute(async (transaction) => {
    await transaction.selectFrom("meetings").select("id").where("id", "=", meetingId).forUpdate().execute();
    const written = writing(meetings);
    await expect.poll(waitingOnALock).toBe(1);
    const ending = meetings.end(alexAndSam.id, meetingId, threeHoursIn);
    await expect.poll(waitingOnALock).toBe(2);
    return { written, ending };
  });

  expect((await written).ok).toBe(true);
  expect(await ending).toEqual({ ok: false, error: "not-endable" });
  expect((await meetings.find(alexAndSam.id, meetingId))?.status).toBe(left);
});

it("writes no phone's id for a Meeting whose starter isn't stored", async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const meetings = makePostgresMeetingsRepository(db);
  await meetings.add({ id: meetingId, householdId: alexAndSam.id, status: "in-progress", startedAt: new Date("2026-11-20T17:00:00Z") });

  await meetings.changeUploadSlot(alexAndSam.id, meetingId, { heldNumber: 0, until: closedSlot, recordingNumber: 1, startersPhoneId: alexsPhoneId });

  const stored = await db.selectFrom("meetings").select("started_on_phone").where("id", "=", meetingId).executeTakeFirstOrThrow();
  expect(stored.started_on_phone).toBeNull();
});

describeOverlappingUploads("Postgres", async () => {
  await storeHouseholds(db, [alexAndSam]);
  return { meetingsRepository: makePostgresMeetingsRepository(db), householdsRepository: makePostgresHouseholdsRepository(db) };
});

it("takes one of twelve recordings confirmed at once for a Household with no subscription", async () => {
  await storeHouseholds(db, [alexAndSam]);
  const clock = makeFakeClock(new Date("2026-11-20T17:00:00Z"));
  const audioStore = makeFakeAudioStore(clock);
  const jobs: Job[] = [];
  const meetings = makeMeetings({
    householdsRepository: makePostgresHouseholdsRepository(db),
    meetingsRepository: makePostgresMeetingsRepository(db),
    audioStore,
    workQueue: makeFakeWorkQueue(async (job) => {
      jobs.push(job);
    }),
    entitlementProvider: makeFakeEntitlementProvider(),
    idGenerator: { newMeetingId: () => MeetingId.parse(randomUUID()) },
    clock,
  });
  const waiting: MeetingId[] = [];
  for (let started = 0; started < 12; started += 1) {
    clock.set(new Date(clock.now().getTime() + 5 * 60 * 60_000));
    const meeting = await meetings.startUnscheduledMeetingFor(alexIdentity);
    if (!meeting.ok) throw new Error(meeting.error);
    await meetings.recordConsentFor(alexIdentity, meeting.value.meeting.id);
    waiting.push(meeting.value.meeting.id);
  }
  for (const id of waiting) {
    const slot = await meetings.requestUploadSlotFor(alexIdentity, id);
    if (!slot.ok) throw new Error(slot.error);
    audioStore.receive(slot.value, recording);
  }

  const confirmed = await Promise.all(waiting.map((id) => meetings.confirmUploadFor(alexIdentity, id)));

  expect(confirmed.filter(({ ok }) => ok)).toHaveLength(1);
  expect(confirmed.filter((answer) => !answer.ok && answer.error === "no-entitlement")).toHaveLength(11);
  expect(jobs).toHaveLength(1);
  expect(waiting.filter((id) => audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId: id }))).toHaveLength(1);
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
