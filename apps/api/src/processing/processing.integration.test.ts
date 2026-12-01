import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { MeetingAnalysis, MeetingId } from "@kin/shared";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeBlobAudioStore } from "../audio/blob-audio-store";
import type { ReadSlot } from "../audio/ports";
import { systemClock } from "../clock/system-clock";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { makePostgresSummariesRepository } from "../summaries/postgres-summaries-repository";
import { useAzurite } from "../testing/azurite";
import { alexAndSam, alexIdentity as alex } from "../testing/households";
import { processMeetingJob } from "../testing/meetings";
import { storeHouseholds } from "../testing/postgres-households";
import { recording } from "../testing/recording";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import { makeFakeMeetingAnalyzer } from "./fake-meeting-analyzer";
import { makeFakeTranscriber } from "./fake-transcriber";
import type { MeetingAnalyzer, Transcriber } from "./ports";
import { makeProcessing } from "./shell";
import { unavailableMeetingAnalyzer, unavailableTranscriber } from "./unavailable-services";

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
  actionItems: [],
  memories: [{ text: "Wants to visit Asheville", kind: "intention" }],
};

const readThroughBlobStorage = async (slot: ReadSlot) => {
  const response = await fetch(slot.url);
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined;
};

const onPostgresAndBlobStorage = async (services: { transcriber: Transcriber; meetingAnalyzer: MeetingAnalyzer }) => {
  const householdsRepository = await storeHouseholds(db, [alexAndSam]);
  containersMade += 1;
  const audioStore = makeBlobAudioStore(
    { connectionString: azuriteConnectionString(), containerPrefix: `processing${containersMade}`, emulator: true },
    systemClock,
  );
  const meetingsRepository = makePostgresMeetingsRepository(db);
  const summariesRepository = makePostgresSummariesRepository(db);
  const idGenerator = makeCryptoIdGenerator();
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    audioStore,
    workQueue: makeIdleWorkQueue(),
    idGenerator,
    clock: systemClock,
  });
  const processing = makeProcessing({
    householdsRepository,
    meetingsRepository,
    summariesRepository,
    audioStore,
    ...services,
    idGenerator,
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

  return {
    process: () => processing.processMeeting(processMeetingJob(alexAndSam.id, meetingId)),
    meeting: () => meetingsRepository.find(alexAndSam.id, meetingId),
    summary: () => summariesRepository.find(alexAndSam.id, meetingId),
    audio: () => audioStore.get({ householdId: alexAndSam.id, meetingId }),
  };
};

describe("processing a Meeting on Postgres and Blob Storage", () => {
  it("transcribes the audio read through its slot, saves the Summary, deletes the audio, and does it once", async () => {
    const transcriber = makeFakeTranscriber(readThroughBlobStorage);
    transcriber.answers(alexAndSam.language, transcript);
    const meetingAnalyzer = makeFakeMeetingAnalyzer();
    meetingAnalyzer.answers(alexAndSam.language, analysis);
    const test = await onPostgresAndBlobStorage({ transcriber, meetingAnalyzer });

    await test.process();
    const summarized = await test.summary();
    await test.process();

    expect(summarized).toMatchObject({ transcript, decisions: [analysis.decisions[0]], memories: [analysis.memories[0]] });
    expect(await test.summary()).toEqual(summarized);
    expect((await test.meeting())?.status).toBe("summarized");
    expect(await test.audio()).toBeUndefined();
  });

  it("fails the Meeting and keeps its audio while transcription isn't available, as in the work Function", async () => {
    const test = await onPostgresAndBlobStorage({
      transcriber: unavailableTranscriber,
      meetingAnalyzer: unavailableMeetingAnalyzer,
    });

    await test.process();

    expect(await test.meeting()).toMatchObject({ status: "failed", failureReason: "transcription-failed" });
    expect(await test.summary()).toBeUndefined();
    expect(await test.audio()).toEqual(recording);
  });
});
