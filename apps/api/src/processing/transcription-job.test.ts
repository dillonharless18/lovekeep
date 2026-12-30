import { HouseholdId, MAX_SEGMENT_LENGTH, MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import {
  afterMissingOutput,
  followUpOn,
  jobNameOf,
  outputKeyOf,
  recordingKeyOf,
  transcribeLanguages,
  transcriptFrom,
} from "./transcription-job";

const recording = {
  householdId: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  slotNumber: 2,
};

describe("a transcription job's names", () => {
  it("name the job after its recording, in characters Transcribe takes", () => {
    const name = jobNameOf("lovekeep", recording);

    expect(name).toBe("lovekeep-7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d-2");
    expect(name).toMatch(/^[0-9a-zA-Z._-]{1,200}$/);
  });

  it("find the recording where the audio store keeps it", () => {
    expect(recordingKeyOf("meeting-audio", recording)).toBe(
      "meeting-audio/3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f/7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d/2",
    );
    expect(recordingKeyOf("meeting-audio", { ...recording, slotNumber: 0 })).toBe(
      "meeting-audio/3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f/7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
    );
  });

  it("put the output under its Household, ending in .json so that Transcribe takes it as the whole name", () => {
    expect(outputKeyOf("transcripts", recording)).toBe(
      "transcripts/3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f/7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d/2.json",
    );
  });
});

it("transcribes English as it is spoken in the United States", () => {
  expect(transcribeLanguages.en).toBe("en-US");
});

describe("what follows a transcription job's state", () => {
  const until = new Date("2026-11-20T18:20:00Z");
  const before = new Date("2026-11-20T18:19:59Z");

  it.each([
    ["QUEUED", "before", before, "wait"],
    ["IN_PROGRESS", "before", before, "wait"],
    ["QUEUED", "at", until, "leave-running"],
    ["IN_PROGRESS", "at", until, "leave-running"],
    ["COMPLETED", "at", until, "read-output"],
    ["FAILED", "at", until, "job-failed"],
    ["GONE", "before", before, "job-gone"],
  ] as const)("when it is %s %s the end of patience", (state, _, now, followUp) => {
    expect(followUpOn(state, now, until)).toBe(followUp);
  });

  it("is one new job when an earlier run's output is gone, and none when this run's own is", () => {
    expect(afterMissingOutput("found", false)).toBe("start-again");
    expect(afterMissingOutput("found", true)).toBe("give-up");
    expect(afterMissingOutput("started", false)).toBe("give-up");
  });
});

describe("a Transcript read from Transcribe's output", () => {
  const holdOn = { id: 0, transcript: "I've been on hold for an hour.", start_time: "4.87", end_time: "6.88", speaker_label: "spk_0", items: [0, 1] };
  const sorry = { id: 1, transcript: "Sorry about that.", start_time: "8.49", end_time: "9.24", speaker_label: "spk_1", items: [2] };
  const outputWith = (audioSegments: unknown, more: object = {}) =>
    JSON.stringify({
      jobName: "my-first-transcription-job",
      accountId: "111122223333",
      results: {
        transcripts: [{ transcript: "I've been on hold for an hour. Sorry about that." }],
        speaker_labels: { channel_label: "ch_0", speakers: 2, segments: [] },
        items: [{ id: 0, start_time: "4.87", speaker_label: "spk_0", end_time: "5.02", alternatives: [], type: "pronunciation" }],
        audio_segments: audioSegments,
      },
      status: "COMPLETED",
      ...more,
    });

  it("holds what each speaker said, in order, the first speaker being Speaker 1", () => {
    expect(transcriptFrom(outputWith([holdOn, sorry]))).toEqual({
      ok: true,
      value: {
        segments: [
          { speaker: "Speaker 1", text: "I've been on hold for an hour." },
          { speaker: "Speaker 2", text: "Sorry about that." },
        ],
      },
    });
  });

  it("is the same when Transcribe adds fields of its own", () => {
    const added = { added_by_transcribe: "later" };
    expect(transcriptFrom(outputWith([{ ...sorry, ...added }], added))).toEqual({
      ok: true,
      value: { segments: [{ speaker: "Speaker 2", text: "Sorry about that." }] },
    });
  });

  it("leaves out a stretch without words, and is empty when nobody spoke", () => {
    expect(transcriptFrom(outputWith([{ ...holdOn, transcript: " " }, sorry]))).toMatchObject({ value: { segments: [{ speaker: "Speaker 2" }] } });
    expect(transcriptFrom(outputWith([]))).toEqual({ ok: true, value: { segments: [] } });
  });

  const segmentsOf = (spokenText: string) => {
    const read = transcriptFrom(outputWith([{ ...sorry, transcript: spokenText }]));
    if (!read.ok) throw new Error(read.error);
    return read.value.segments;
  };

  it("splits a stretch too long for one segment between words, losing none and keeping its speaker", () => {
    const words = "wonder ".repeat(3_000).trim();

    const segments = segmentsOf(words);

    expect(segments).toHaveLength(3);
    expect(segments.map(({ text }) => text).join(" ")).toBe(words);
    expect(segments.every(({ speaker, text }) => speaker === "Speaker 2" && text.length <= MAX_SEGMENT_LENGTH)).toBe(true);
  });

  it("splits a stretch into ten thousand segments when the words are far apart", () => {
    const words = Array.from({ length: 10_000 }, (_, index) => `w${index}`);

    const segments = segmentsOf(words.join(" ".repeat(MAX_SEGMENT_LENGTH)));

    expect(segments.map(({ text }) => text)).toEqual(words);
  });

  it.each([
    ["leaves a stretch of exactly the longest segment whole", "a".repeat(MAX_SEGMENT_LENGTH), [MAX_SEGMENT_LENGTH]],
    ["fills a segment whose words end exactly at the limit", `b ${"a".repeat(MAX_SEGMENT_LENGTH - 2)} b`, [MAX_SEGMENT_LENGTH, 1]],
    ["splits a word one character too long, though a space follows it", `${"a".repeat(MAX_SEGMENT_LENGTH + 1)} b`, [MAX_SEGMENT_LENGTH, 3]],
    ["splits a single word too long for one segment at the limit", "a".repeat(MAX_SEGMENT_LENGTH + 5), [MAX_SEGMENT_LENGTH, 5]],
  ])("%s", (_, spokenText, lengths) => {
    expect(segmentsOf(spokenText).map(({ text }) => text.length)).toEqual(lengths);
  });

  it.each([
    ["isn't JSON", "I've been on hold"],
    ["has no speaker-labelled text", outputWith(undefined)],
    ["doesn't say who spoke", outputWith([{ ...holdOn, speaker_label: undefined }])],
    ["names a speaker in a way Transcribe doesn't", outputWith([{ ...holdOn, speaker_label: "Alex" }])],
    ["holds text a Transcript refuses", outputWith([{ ...holdOn, transcript: "Hold\u0007 on" }])],
  ])("is refused when the output %s", (_, output) => {
    expect(transcriptFrom(output)).toEqual({ ok: false, error: "transcription-failed" });
  });
});
