import { HouseholdId, MeetingId, Transcript } from "@lovekeep/shared";
import { addAbortSignal, Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { fifteenMinutesFrom, kept, readSlotOrThrow } from "../audio/audio-store.shared-suite";
import { makeS3AudioStore } from "../audio/s3-audio-store";
import { makeStandInS3, s3Error } from "../audio/stand-in-s3";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakePause } from "../clock/fake-pause";
import { makeStandInTranscribe, pastTheDeadline, transcribeError, transcribeOutput } from "./stand-in-transcribe";
import { makeTranscribeTranscriber, type TranscribeTranscriberConfig } from "./transcribe-transcriber";

const householdId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const meetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const recording = { householdId, meetingId, slotNumber: 1 };
const keptKey = `meeting-audio/${householdId}/${meetingId}/1`;
const outputKey = `transcripts/${householdId}/${meetingId}/1.json`;
const jobName = `lovekeep-${meetingId}-1`;

const PATIENCE_MS = 20 * 60_000;
const spoken = transcribeOutput([
  { speaker: 0, text: "Should we go to Asheville?" },
  { speaker: 1, text: "Yes!" },
]);
const completes = { kind: "completes", output: spoken } as const;
const segments = [
  { speaker: "Speaker 1", text: "Should we go to Asheville?" },
  { speaker: "Speaker 2", text: "Yes!" },
];
const transcribed = { ok: true, value: { segments } };
const failed = { ok: false, error: "transcription-failed" };
const unavailable = { ok: false, error: "transcription-unavailable" };

const credentials = { accessKeyId: "test-key", secretAccessKey: "test-secret" };

const setUp = async (settings: Partial<TranscribeTranscriberConfig> = {}) => {
  const clock = makeFakeClock(new Date("2026-11-20T18:00:00Z"));
  let s3Refuses: Parameters<typeof makeStandInS3>[1];
  let transcribeRefuses: Parameters<typeof makeStandInTranscribe>[1];
  const bucket = "recordings";
  const region = "us-east-1";
  const s3 = makeStandInS3(clock, (request) => s3Refuses?.(request));
  const transcribe = makeStandInTranscribe({ clock, s3, bucket }, (request) => transcribeRefuses?.(request));
  transcribe.nextJobs(completes, 5 * 60_000);
  const store = makeS3AudioStore({ region, bucket, credentials, keyPrefix: "meeting-audio", requestHandler: s3.requestHandler }, clock);
  const upload = async (slot: { readonly url: string }, bytes: Uint8Array) =>
    s3.throughUrl("PUT", slot.url, bytes).status === 200 ? ("stored" as const) : ("refused" as const);
  await kept({ store, now: clock.now, upload }, recording);
  const audio = await readSlotOrThrow(store, recording, fifteenMinutesFrom(clock));
  const transcriber = makeTranscribeTranscriber(
    {
      region,
      bucket,
      audioKeyPrefix: "meeting-audio",
      transcriptKeyPrefix: "transcripts",
      jobNamePrefix: "lovekeep",
      patienceMs: PATIENCE_MS,
      pollEveryMs: 10_000,
      transcribeConnection: { credentials, requestHandler: transcribe.requestHandler },
      s3Connection: { credentials, requestHandler: s3.requestHandler },
      ...settings,
    },
    { clock, pause: makeFakePause(clock) },
  );
  return {
    s3,
    transcribe,
    run: () => transcriber.transcribe({ recording, audio, language: "en" }),
    refuseS3: (refuses: typeof s3Refuses) => {
      s3Refuses = refuses;
    },
    refuseTranscribe: (refuses: typeof transcribeRefuses) => {
      transcribeRefuses = refuses;
    },
    leftovers: () => ({ jobs: transcribe.jobNames(), transcripts: s3.names().filter((name) => name.startsWith("transcripts/")) }),
  };
};

const nothing = { jobs: [], transcripts: [] };

describe("the Transcribe transcriber", () => {
  it("transcribes a stored recording, telling the speakers apart, and leaves only the recording behind", async () => {
    const test = await setUp();

    expect(await test.run()).toEqual(transcribed);

    expect(test.leftovers()).toEqual(nothing);
    expect(test.s3.names()).toContain(keptKey);
  });

  it("answers unavailable when its patience runs out, and the next run carries on with the same job, paying once", async () => {
    const test = await setUp();
    test.transcribe.nextJobs(completes, PATIENCE_MS + 60_000);

    expect(await test.run()).toEqual(unavailable);
    expect(test.leftovers()).toEqual({ jobs: [jobName], transcripts: [] });

    expect(await test.run()).toEqual(transcribed);
    expect(test.transcribe.jobsPaidFor()).toBe(1);
    expect(test.leftovers()).toEqual(nothing);
  });

  it("answers failed when the job fails, even after patience ran out, clearing it so that a retry starts a new one", async () => {
    const test = await setUp();
    test.transcribe.nextJobs({ kind: "fails" }, PATIENCE_MS + 60_000);

    expect(await test.run()).toEqual(unavailable);
    expect(await test.run()).toEqual(failed);
    expect(test.transcribe.jobsPaidFor()).toBe(1);
    expect(test.leftovers()).toEqual(nothing);

    test.transcribe.nextJobs(completes);
    expect(await test.run()).toEqual(transcribed);
  });

  it("starts again when an earlier run ended between deleting the output and the job", async () => {
    const test = await setUp();
    test.transcribe.nextJobs({ kind: "completes-without-output" }, PATIENCE_MS + 60_000);
    await test.run();
    test.transcribe.nextJobs(completes);

    expect(await test.run()).toEqual(transcribed);
    expect(test.transcribe.jobsPaidFor()).toBe(2);
    expect(test.leftovers()).toEqual(nothing);
  });

  it("answers unavailable, without paying again, when its own job completes and leaves no output", async () => {
    const test = await setUp();
    test.transcribe.nextJobs({ kind: "completes-without-output" });

    expect(await test.run()).toEqual(unavailable);
    expect(test.transcribe.jobsPaidFor()).toBe(1);
    expect(test.leftovers()).toEqual(nothing);
  });

  it("answers unavailable, without paying again, when another run finishes with the job first", async () => {
    const test = await setUp();
    test.refuseTranscribe(({ operation }) => {
      if (operation === "GetTranscriptionJob") test.transcribe.removeJobs();
      return undefined;
    });

    expect(await test.run()).toEqual(unavailable);
    expect(test.transcribe.jobsPaidFor()).toBe(1);
  });

  it("starts again only once when a deleted job's name stays taken", async () => {
    const test = await setUp();
    test.transcribe.nextJobs({ kind: "completes-without-output" }, PATIENCE_MS + 60_000);
    await test.run();
    let deletions = 0;
    test.refuseTranscribe(({ operation }) => {
      if (operation !== "DeleteTranscriptionJob") return undefined;
      deletions += 1;
      return deletions > 2 ? transcribeError("BadRequestException") : { status: 200, body: {} };
    });

    expect(await test.run()).toEqual(unavailable);
  });

  it("answers failed for output it can't read, keeping it so that reading it again isn't paid for", async () => {
    const test = await setUp();
    test.transcribe.nextJobs({ kind: "completes", output: "Should we go to Asheville?" });

    expect([await test.run(), await test.run()]).toEqual([failed, failed]);
    expect(test.transcribe.jobsPaidFor()).toBe(1);
    expect(test.leftovers()).toEqual({ jobs: [jobName], transcripts: [outputKey] });
  });

  it("answers failed for output over the size it reads, without reading it, and keeps it", async () => {
    const test = await setUp({ maxOutputBytes: spoken.length - 1 });

    expect(await test.run()).toEqual(failed);
    expect(test.transcribe.jobsPaidFor()).toBe(1);
    expect(test.leftovers()).toEqual({ jobs: [jobName], transcripts: [outputKey] });
  });

  it("reads output of exactly the largest size it reads", async () => {
    const test = await setUp({ maxOutputBytes: spoken.length });

    expect(await test.run()).toEqual(transcribed);
  });

  // AbortSignal.timeout runs on real time, which no fake timer moves.
  const timeoutMs = 20;

  it.each(["StartTranscriptionJob", "GetTranscriptionJob"])("gives up on a Transcribe that never answers %s", async (unanswered) => {
    const test = await setUp({ timeoutMs });
    test.refuseTranscribe(({ operation }) => (operation === unanswered ? "never" : undefined));

    await expect(test.run()).rejects.toThrow(/^Transcription failed: Abort/);
  });

  const ofSize = (bytes: number) => ({ "content-length": String(bytes) });
  const s3Answering = (body: (signal: AbortSignal) => Readable | undefined, headers: Partial<ReturnType<typeof ofSize>> = ofSize(1)) => ({
    handle: async ({ method }: { readonly method: string }, { abortSignal }: { readonly abortSignal: AbortSignal }) =>
      method === "DELETE"
        ? pastTheDeadline(abortSignal)
        : { response: { statusCode: 200, headers, body: body(abortSignal) } },
  });
  const wholeOutput = () => Readable.from([Buffer.from(spoken)]);
  const stalling = (signal: AbortSignal) => addAbortSignal(signal, new Readable({ read: () => undefined }));

  it.each([
    ["answers, then stalls before the end of the output", stalling, /^Transcription failed: ABORT/],
    ["answers without the output", () => undefined, "Transcription failed"],
    ["answers without the output's size", wholeOutput, "S3 answered without a body or its size", {}],
    ["never answers the output's deletion", wholeOutput, /^Transcription failed: Abort/],
  ])("fails, keeping the job, when S3 %s", async (_, body, message, headers = ofSize(spoken.length)) => {
    const test = await setUp({ timeoutMs, s3Connection: { credentials, requestHandler: s3Answering(body, headers) } });

    await expect(test.run()).rejects.toThrow(message);
    expect(test.leftovers()).toEqual({ jobs: [jobName], transcripts: [outputKey] });
  });

  it("still answers with the Transcript when Transcribe never answers the job's deletion", async () => {
    const test = await setUp({ timeoutMs });
    test.refuseTranscribe(({ operation }) => (operation === "DeleteTranscriptionJob" ? "never" : undefined));

    expect(await test.run()).toEqual(transcribed);
    expect(test.leftovers()).toEqual({ jobs: [jobName], transcripts: [] });
  });

  it("lets a bug in reading the output surface as itself, keeping the output", async () => {
    const test = await setUp();
    const bug = new TypeError("a bug in the parser");
    // A mock, because no output makes the parser throw.
    vi.spyOn(Transcript, "safeParse").mockImplementationOnce(() => {
      throw bug;
    });

    await expect(test.run()).rejects.toBe(bug);
    expect(test.leftovers()).toEqual({ jobs: [jobName], transcripts: [outputKey] });
  });

  it("closes an output it won't read, so that its download stops", async () => {
    const body = new Readable({ read: () => undefined });
    const test = await setUp({ s3Connection: { credentials, requestHandler: s3Answering(() => body, ofSize(10 ** 9)) } });

    expect(await test.run()).toEqual(failed);
    expect(body.destroyed).toBe(true);
  });

  it("says so when Transcribe answers without the job's state, instead of calling it a failed transcription", async () => {
    const test = await setUp();
    test.refuseTranscribe(() => ({ status: 200, body: { TranscriptionJob: {} } }));

    await expect(test.run()).rejects.toThrow("Transcribe answered without the job's state");
  });

  it("fails while the output can't be deleted, and the next run reads it again, paying once", async () => {
    const test = await setUp();
    test.refuseS3(({ method }) => (method === "DELETE" ? s3Error(403, "AccessDenied") : undefined));

    await expect(test.run()).rejects.toThrow("Transcription failed: AccessDenied");
    expect(test.leftovers()).toEqual({ jobs: [jobName], transcripts: [outputKey] });

    test.refuseS3(undefined);
    expect(await test.run()).toEqual(transcribed);
    expect(test.transcribe.jobsPaidFor()).toBe(1);
    expect(test.leftovers()).toEqual(nothing);
  });

  it("still answers with the Transcript when only the job can't be deleted", async () => {
    const test = await setUp();
    test.refuseTranscribe(({ operation }) => (operation === "DeleteTranscriptionJob" ? transcribeError("BadRequestException") : undefined));

    expect(await test.run()).toEqual(transcribed);
    expect(test.leftovers()).toEqual({ jobs: [jobName], transcripts: [] });
  });

  it.each(["StartTranscriptionJob", "GetTranscriptionJob"])("fails with the error's name and no id when Transcribe refuses %s", async (refused) => {
    const test = await setUp();
    test.refuseTranscribe(({ operation }) =>
      operation === refused ? transcribeError("AccessDeniedException", `not allowed on ${jobName} for ${keptKey}`) : undefined,
    );

    const error = await test.run().catch((thrown: unknown) => thrown);

    expect(error).toMatchObject({ name: "AccessDeniedException", message: "Transcription failed: AccessDeniedException" });
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toMatch(new RegExp(`${meetingId}|${householdId}`));
  });
});
