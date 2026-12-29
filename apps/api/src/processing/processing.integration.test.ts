import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { MeetingAnalysis, MeetingId } from "@lovekeep/shared";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeBlobAudioStore } from "../audio/blob-audio-store";
import { systemClock } from "../clock/system-clock";
import { composeWorkFunction } from "../composition/work-function";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import { makePostgresHouseholdAccessRepository } from "../households/postgres-household-access-repository";
import { makePostgresHouseholdInvitesRepository } from "../households/postgres-household-invites-repository";
import { makeHouseholds } from "../households/shell";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { uploadSlotOf } from "../meetings/core";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { makePostgresRemindersRepository } from "../reminders/postgres-reminders-repository";
import { makeReminderSchedule } from "../reminders/shell";
import { makePostgresSummariesRepository } from "../summaries/postgres-summaries-repository";
import { makeSummariesHouseholdData } from "../summaries/shell";
import { useAzurite } from "../testing/azurite";
import { readThroughBlobStorage } from "../testing/read-through-blob-storage";
import { alexAndSam, alexId, alexIdentity as alex, samId } from "../testing/households";
import { processMeetingJob } from "../testing/meetings";
import { storeHouseholds } from "../testing/postgres-households";
import { recording } from "../testing/recording";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import { makeFakeMeetingAnalyzer } from "./fake-meeting-analyzer";
import { summaryReadyReminderKey } from "./core";
import { makeFakeTranscriber } from "./fake-transcriber";
import { makeProcessing } from "./shell";

const azuriteConnectionString = useAzurite();
let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;
let containersMade = 0;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  db = connectDatabase(container.getConnectionUri());
  await migrateToLatest(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

const transcript = { segments: [{ speaker: "Speaker 1", text: "Let's go to Asheville in the spring." }] };
const analysis: MeetingAnalysis = {
  decisions: [{ text: "Visit Asheville in the spring" }],
  actionItems: [{ text: "Book the cabin", owner: { kind: "member", memberId: samId }, dueOn: "2026-12-12" }],
  memories: [{ text: "Wants to visit Asheville", kind: "intention" }],
};

const uploadedOnPostgresAndBlobStorage = async () => {
  const householdsRepository = await storeHouseholds(db, [alexAndSam]);
  containersMade += 1;
  const audioStorage = {
    connectionString: azuriteConnectionString(),
    containerPrefix: `processing${containersMade}`,
    emulator: true,
  } as const;
  const audioStore = makeBlobAudioStore(audioStorage, systemClock);
  const meetingsRepository = makePostgresMeetingsRepository(db);
  const summariesRepository = makePostgresSummariesRepository(db);
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    audioStore,
    workQueue: makeIdleWorkQueue(),
    entitlementProvider: makeFakeEntitlementProvider(),
    idGenerator: makeCryptoIdGenerator(),
    clock: systemClock,
  });

  const started = await meetings.startUnscheduledMeetingFor(alex);
  if (!started.ok) throw new Error(started.error);
  const meetingId: MeetingId = started.value.meeting.id;
  await meetings.recordConsentFor(alex, meetingId);
  const slot = await meetings.requestUploadSlotFor(alex, meetingId);
  if (!slot.ok) throw new Error(slot.error);
  await fetch(slot.value.url, { method: slot.value.method, headers: slot.value.headers, body: recording });
  const confirmed = await meetings.confirmUploadFor(alex, meetingId);
  if (!confirmed.ok) throw new Error(confirmed.error);
  const uploaded = await meetingsRepository.find(alexAndSam.id, meetingId);
  if (!uploaded) throw new Error("The confirmed Meeting is stored");

  return {
    meetingId,
    job: processMeetingJob(alexAndSam.id, meetingId),
    audioStorage,
    householdsRepository,
    meetingsRepository,
    summariesRepository,
    audioStore,
    meetings,
    meeting: () => meetingsRepository.find(alexAndSam.id, meetingId),
    summary: () => summariesRepository.find(alexAndSam.id, meetingId),
    audio: () => audioStore.get(uploadSlotOf(uploaded)),
  };
};

const processingOnPostgres = (test: Awaited<ReturnType<typeof uploadedOnPostgresAndBlobStorage>>) => {
  const transcriber = makeFakeTranscriber(readThroughBlobStorage);
  transcriber.answers(alexAndSam.language, transcript);
  const meetingAnalyzer = makeFakeMeetingAnalyzer();
  meetingAnalyzer.answers(alexAndSam.language, analysis);
  const remindersRepository = makePostgresRemindersRepository(db);
  const idGenerator = makeCryptoIdGenerator();
  const reminders = makeReminderSchedule({ remindersRepository, idGenerator });
  const processing = makeProcessing({ ...test, transcriber, meetingAnalyzer, reminders, idGenerator, clock: systemClock });
  return { processing, meetingAnalyzer, remindersRepository, idGenerator };
};

describe("processing a Meeting on Postgres and Blob Storage", () => {
  it("transcribes the audio read through its slot, saves the Summary, deletes the audio, and does it once", async () => {
    const test = await uploadedOnPostgresAndBlobStorage();
    const { processing, remindersRepository } = processingOnPostgres(test);

    await processing.processMeeting(test.job);
    const summarized = await test.summary();
    await processing.processMeeting(test.job);

    expect(summarized).toMatchObject({
      transcript,
      decisions: [analysis.decisions[0]],
      actionItems: [{ text: "Book the cabin", owner: { kind: "member", memberId: samId }, dueOn: "2026-12-12" }],
      memories: [analysis.memories[0]],
    });
    expect(await test.summary()).toEqual(summarized);
    expect((await test.meeting())?.status).toBe("summarized");
    expect(await test.audio()).toBeUndefined();
    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([
      expect.objectContaining({ key: summaryReadyReminderKey(test.meetingId), memberIds: [alexId, samId] }),
    ]);
  });

  it("keeps no Summary and holds no push for a Household deleted while its Meeting was processing", async () => {
    const test = await uploadedOnPostgresAndBlobStorage();
    const { processing, meetingAnalyzer, remindersRepository, idGenerator } = processingOnPostgres(test);
    const households = makeHouseholds({
      householdsRepository: test.householdsRepository,
      householdAccessRepository: makePostgresHouseholdAccessRepository(db),
      householdInvitesRepository: makePostgresHouseholdInvitesRepository(db),
      meetingsRepository: test.meetingsRepository,
      idGenerator,
      clock: systemClock,
      dataOwners: [makeSummariesHouseholdData(test), test.meetings.householdData],
      timeZoneFollowers: [],
    });
    const releaseAnalysis = meetingAnalyzer.holdAnalyses();
    const processed = processing.processMeeting(test.job);
    const deleted = await households.deleteHouseholdFor(alex);

    releaseAnalysis();
    await processed;

    expect(deleted).toEqual({ ok: true, value: undefined });
    expect(await test.summary()).toBeUndefined();
    expect(await test.meeting()).toBeUndefined();
    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
  });

  it("fails the Meeting in the work Function, keeping its audio, while transcription isn't available", async () => {
    const test = await uploadedOnPostgresAndBlobStorage();
    const work = composeWorkFunction({ databaseUrl: container.getConnectionUri(), audioStorage: test.audioStorage });

    try {
      await work.handle(test.job);
    } finally {
      await work.close();
    }

    expect(await test.meeting()).toMatchObject({ status: "failed", failureReason: "transcription-unavailable" });
    expect(await test.summary()).toBeUndefined();
    expect(await test.audio()).toEqual(recording);
  });
});
