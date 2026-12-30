import { err, ok, Transcript, type Language, type Result } from "@lovekeep/shared";
import { z } from "zod";
import { keptNameOf } from "../audio/audio-names";
import type { SlotAudio } from "../audio/ports";

export type TranscriptionJobState = "QUEUED" | "IN_PROGRESS" | "COMPLETED" | "FAILED" | "GONE";
export type JobOrigin = "started" | "found";
export type JobEnd = "read-output" | "job-failed" | "job-gone" | "leave-running";

export const transcribeLanguages = { en: "en-US" } as const satisfies Record<Language, string>;

export const jobNameOf = (prefix: string, { meetingId, slotNumber }: SlotAudio) => `${prefix}-${meetingId}-${slotNumber}`;

export const recordingKeyOf = (prefix: string, recording: SlotAudio) => `${prefix}/${recording.householdId}/${keptNameOf(recording)}`;

export const outputKeyOf = (prefix: string, { householdId, meetingId, slotNumber }: SlotAudio) =>
  `${prefix}/${householdId}/${meetingId}/${slotNumber}.json`;

export const followUpOn = (state: TranscriptionJobState, now: Date, until: Date): JobEnd | "wait" => {
  switch (state) {
    case "COMPLETED":
      return "read-output";
    case "FAILED":
      return "job-failed";
    case "GONE":
      return "job-gone";
    case "QUEUED":
    case "IN_PROGRESS":
      return now < until ? "wait" : "leave-running";
  }
};

export const afterMissingOutput = (origin: JobOrigin) => (origin === "found" ? "start-again" : "give-up");

const SPEAKER = /^spk_(\d+)$/;

const TranscribeOutput = z.strictObject({
  jobName: z.string(),
  accountId: z.string(),
  status: z.literal("COMPLETED"),
  results: z.strictObject({
    transcripts: z.unknown(),
    speaker_labels: z.unknown().optional(),
    items: z.unknown(),
    audio_segments: z.array(
      z.strictObject({
        id: z.number(),
        transcript: z.string(),
        start_time: z.string(),
        end_time: z.string(),
        speaker_label: z.string().regex(SPEAKER),
        items: z.array(z.number()),
      }),
    ),
  }),
});

const jsonIn = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const speakerNamed = (label: string) => `Speaker ${Number(label.replace(SPEAKER, "$1")) + 1}`;

export const transcriptFrom = (output: string): Result<Transcript, "transcription-failed"> => {
  const read = TranscribeOutput.safeParse(jsonIn(output));
  if (!read.success) return err("transcription-failed");
  const spoken = read.data.results.audio_segments.filter(({ transcript }) => transcript.trim() !== "");
  const transcript = Transcript.safeParse({
    segments: spoken.map((segment) => ({ speaker: speakerNamed(segment.speaker_label), text: segment.transcript })),
  });
  return transcript.success ? ok(transcript.data) : err("transcription-failed");
};
