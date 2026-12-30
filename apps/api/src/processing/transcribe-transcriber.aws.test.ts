import { DeleteObjectCommand, HeadObjectCommand, paginateListObjectsV2, S3Client } from "@aws-sdk/client-s3";
import { DeleteTranscriptionJobCommand, GetTranscriptionJobCommand, NotFoundException, TranscribeClient } from "@aws-sdk/client-transcribe";
import { MeetingId } from "@lovekeep/shared";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { fifteenMinutesFrom, kept, readSlotOrThrow } from "../audio/audio-store.shared-suite";
import type { SlotAudio, UploadSlot } from "../audio/ports";
import { makeS3AudioStore } from "../audio/s3-audio-store";
import { systemClock } from "../clock/system-clock";
import { systemPause } from "../clock/system-pause";
import { decideTestCorner } from "../testing/aws-test-corner";
import { freshStorageName } from "../testing/fresh-storage-name";
import { alexAndSam } from "../testing/households";
import { makeTranscribeTranscriber } from "./transcribe-transcriber";
import { jobNameOf, outputKeyOf } from "./transcription-job";

const bucket = process.env.LOVEKEEP_AWS_TEST_BUCKET ?? "";
const region = process.env.AWS_REGION ?? "";
const isAsked = bucket !== "" && region !== "";
const corner = decideTestCorner(bucket);
if (isAsked && corner.kind === "refuse") throw new Error(corner.reason);

const jobNamePrefix = freshStorageName("lovekeep-test");
const audioKeyPrefix = `${jobNamePrefix}/meeting-audio`;
const transcriptKeyPrefix = `${jobNamePrefix}/transcripts`;

const JOB_ENDS_WITHIN_MS = 10 * 60_000;
const POLL_EVERY_MS = 5_000;
const TEST_TIMEOUT_MS = 2 * JOB_ENDS_WITHIN_MS;

const newRecording = (): SlotAudio => ({ householdId: alexAndSam.id, meetingId: MeetingId.parse(randomUUID()), slotNumber: 1 });

describe.skipIf(!isAsked)("on real Transcribe, a paid service (runs only with LOVEKEEP_AWS_TEST_BUCKET and AWS_REGION set)", () => {
  const s3 = new S3Client({ region: region || "us-east-1" });
  const transcribe = new TranscribeClient({ region: region || "us-east-1" });
  const twoVoices = newRecording();
  const notAudio = newRecording();

  const keysUnder = async (Prefix: string) => {
    const keys: string[] = [];
    for await (const { Contents = [] } of paginateListObjectsV2({ client: s3 }, { Bucket: bucket, Prefix })) {
      keys.push(...Contents.flatMap(({ Key }) => Key ?? []));
    }
    return keys;
  };

  const jobOf = (recording: SlotAudio) => ({ TranscriptionJobName: jobNameOf(jobNamePrefix, recording) });

  const progressOf = async (recording: SlotAudio) => {
    try {
      const { TranscriptionJob } = await transcribe.send(new GetTranscriptionJobCommand(jobOf(recording)));
      return { state: TranscriptionJob?.TranscriptionJobStatus, failureReason: TranscriptionJob?.FailureReason };
    } catch (error) {
      if (error instanceof NotFoundException) return { state: "GONE" };
      throw error;
    }
  };

  const progressOnceEnded = async (recording: SlotAudio) => {
    const until = Date.now() + JOB_ENDS_WITHIN_MS;
    let progress = await progressOf(recording);
    while ((progress.state === "QUEUED" || progress.state === "IN_PROGRESS") && Date.now() < until) {
      await systemPause(POLL_EVERY_MS);
      progress = await progressOf(recording);
    }
    return progress;
  };

  const deleteLeftoverJob = async (recording: SlotAudio) => {
    const { state } = await progressOnceEnded(recording);
    if (state !== "GONE") await transcribe.send(new DeleteTranscriptionJobCommand(jobOf(recording)));
  };

  const deleteObjects = async () => {
    for (const Key of await keysUnder(`${jobNamePrefix}/`)) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key }));
  };

  afterAll(async () => {
    const jobs = await Promise.allSettled([twoVoices, notAudio].map(deleteLeftoverJob));
    await deleteObjects();
    expect(jobs.filter(({ status }) => status === "rejected")).toEqual([]);
  }, TEST_TIMEOUT_MS);

  const requestFor = async (recording: SlotAudio, audio: Uint8Array<ArrayBuffer>) => {
    const store = makeS3AudioStore({ region, bucket, keyPrefix: audioKeyPrefix }, systemClock);
    const upload = async (slot: UploadSlot, body: Uint8Array) => {
      const response = await fetch(slot.url, { method: slot.method, headers: slot.headers, body });
      return response.ok ? "stored" : "refused";
    };
    await kept({ store, now: systemClock.now, upload }, recording, audio);
    return { recording, audio: await readSlotOrThrow(store, recording, fifteenMinutesFrom(systemClock)), language: "en" } as const;
  };

  const transcriberWaiting = (patienceMs: number) =>
    makeTranscribeTranscriber(
      { region, bucket, audioKeyPrefix, transcriptKeyPrefix, jobNamePrefix, patienceMs, pollEveryMs: POLL_EVERY_MS },
      { clock: systemClock, pause: systemPause },
    );

  it("tells two voices apart, carrying on with the job an impatient run left, and leaves no job or output", async () => {
    const request = await requestFor(twoVoices, await readFile(new URL("two-voices.m4a", import.meta.url)));

    expect(await transcriberWaiting(0).transcribe(request)).toEqual({ ok: false, error: "transcription-unavailable" });
    const { state, failureReason } = await progressOnceEnded(twoVoices);
    expect(state, `AWS's reason: ${failureReason ?? "none given"}`).toBe("COMPLETED");
    const outputKey = outputKeyOf(transcriptKeyPrefix, twoVoices);
    expect(await keysUnder(`${transcriptKeyPrefix}/`)).toEqual([outputKey]);
    const { ContentLength } = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: outputKey }));
    console.info(`Transcribe's output: ${ContentLength} bytes`);

    const transcribed = await transcriberWaiting(JOB_ENDS_WITHIN_MS).transcribe(request);

    if (!transcribed.ok) throw new Error(transcribed.error);
    console.info(`Its longest segment: ${Math.max(...transcribed.value.segments.map(({ text }) => text.length))} characters`);
    const speakerSaying = (word: string) => transcribed.value.segments.find(({ text }) => text.toLowerCase().includes(word))?.speaker;
    expect(speakerSaying("cabin")).toMatch(/^Speaker [12]$/);
    expect(speakerSaying("manager")).toMatch(/^Speaker [12]$/);
    expect(speakerSaying("manager")).not.toBe(speakerSaying("cabin"));
    expect(await progressOf(twoVoices)).toEqual({ state: "GONE" });
    expect(await keysUnder(`${transcriptKeyPrefix}/`)).toEqual([]);
  }, TEST_TIMEOUT_MS);

  it("answers failed for a recording that isn't audio, and leaves no job or output", async () => {
    const request = await requestFor(notAudio, new TextEncoder().encode("This is not a recording."));

    expect(await transcriberWaiting(JOB_ENDS_WITHIN_MS).transcribe(request)).toEqual({ ok: false, error: "transcription-failed" });

    expect(await progressOf(notAudio)).toEqual({ state: "GONE" });
    expect(await keysUnder(outputKeyOf(transcriptKeyPrefix, notAudio))).toEqual([]);
  }, TEST_TIMEOUT_MS);
});
