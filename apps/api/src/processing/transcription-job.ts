import { err, MAX_SEGMENT_LENGTH, ok, Transcript, type HouseholdId, type Language, type Result } from "@lovekeep/shared";
import { z } from "zod";
import { keptNameOf } from "../audio/audio-names";
import type { MeetingSlot } from "../audio/meeting-audio";

type StoredRecording = MeetingSlot & { readonly householdId: HouseholdId };

export type TranscriptionJobState = "QUEUED" | "IN_PROGRESS" | "COMPLETED" | "FAILED" | "GONE";
export type JobOrigin = "started" | "found";
export type JobEnd = "read-output" | "job-failed" | "job-gone" | "leave-running";

export const transcribeLanguages = { en: "en-US" } as const satisfies Record<Language, string>;

export const jobNameOf = (prefix: string, { meetingId, slotNumber }: MeetingSlot) => `${prefix}-${meetingId}-${slotNumber}`;

export const recordingKeyOf = (prefix: string, recording: StoredRecording) => `${prefix}/${recording.householdId}/${keptNameOf(recording)}`;

export const outputKeyOf = (prefix: string, { householdId, meetingId, slotNumber }: StoredRecording) =>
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

export const afterMissingOutput = (origin: JobOrigin, hasStartedAgain: boolean) =>
  origin === "found" && !hasStartedAgain ? "start-again" : "give-up";

const SPEAKER = /^spk_(\d+)$/;

const TranscribeOutput = z.object({
  results: z.object({
    audio_segments: z.array(z.object({ transcript: z.string(), speaker_label: z.string().regex(SPEAKER) })),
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

const splitBetweenWords = (text: string): readonly string[] => {
  const pieces: string[] = [];
  let rest = text.trim();
  while (rest.length > MAX_SEGMENT_LENGTH) {
    const lastSpace = rest.lastIndexOf(" ", MAX_SEGMENT_LENGTH);
    const end = lastSpace === -1 ? MAX_SEGMENT_LENGTH : lastSpace;
    pieces.push(rest.slice(0, end));
    rest = rest.slice(end).trim();
  }
  return [...pieces, rest];
};

export const transcriptFrom = (output: string): Result<Transcript, "transcription-failed"> => {
  const read = TranscribeOutput.safeParse(jsonIn(output));
  if (!read.success) return err("transcription-failed");
  const spoken = read.data.results.audio_segments.filter(({ transcript }) => transcript.trim() !== "");
  const transcript = Transcript.safeParse({
    segments: spoken.flatMap(({ speaker_label, transcript: words }) =>
      splitBetweenWords(words).map((text) => ({ speaker: speakerNamed(speaker_label), text })),
    ),
  });
  return transcript.success ? ok(transcript.data) : err("transcription-failed");
};
