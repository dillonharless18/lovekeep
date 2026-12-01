import {
  MAX_AUDIO_BYTES,
  type ActionItemOwner,
  type MeetingAnalysis,
  type ProcessingFailureReason,
  type Transcript,
} from "@kin/shared";
import type { ReadSlot } from "../audio/ports";
import type { Household } from "../households/core";
import type { IdGenerator } from "../ids/ports";
import type { Meeting } from "../meetings/core";
import type { MeetingSummary } from "../summaries/core";

export const AUDIO_READ_LIFETIME_MS = 60 * 60_000;

export type ProcessingStart =
  | { readonly kind: "skip" }
  | {
      readonly kind: "start";
      readonly household: Household;
      readonly meeting: Meeting;
      readonly audioVersion: string;
      readonly readSlotExpiresAt: Date;
    };

export const decideProcessingStart = (input: {
  readonly household: Household | undefined;
  readonly meeting: Meeting | undefined;
  readonly now: Date;
}): ProcessingStart => {
  const { household, meeting, now } = input;
  if (!household || meeting?.status !== "uploaded") return { kind: "skip" };
  if (meeting.audioVersion === undefined) throw new Error("An uploaded Meeting has its audio's version");
  return {
    kind: "start",
    household,
    meeting,
    audioVersion: meeting.audioVersion,
    readSlotExpiresAt: new Date(now.getTime() + AUDIO_READ_LIFETIME_MS),
  };
};

export type ProcessingFailure = {
  readonly reason: ProcessingFailureReason;
  readonly deleteAudio: boolean;
};

const failingWith = (reason: ProcessingFailureReason, deleteAudio: boolean): ProcessingFailure => ({ reason, deleteAudio });

export const failureKeepingAudio = (reason: ProcessingFailureReason) => failingWith(reason, false);

export type AudioCheck =
  | { readonly kind: "transcribe"; readonly audio: ReadSlot }
  | { readonly kind: "fail"; readonly failure: ProcessingFailure };

const failsWithAudioDeleted = (reason: ProcessingFailureReason): AudioCheck => ({
  kind: "fail",
  failure: failingWith(reason, true),
});

export const checkAudio = (audio: ReadSlot | undefined): AudioCheck => {
  if (!audio) return failsWithAudioDeleted("audio-missing");
  if (audio.sizeBytes === 0) return failsWithAudioDeleted("audio-empty");
  if (audio.sizeBytes > MAX_AUDIO_BYTES) return failsWithAudioDeleted("audio-too-large");
  return { kind: "transcribe", audio };
};

const ownerAmong = (household: Household, owner: ActionItemOwner | null): ActionItemOwner | null =>
  owner?.kind === "member" && !household.members.some(({ id }) => id === owner.memberId) ? null : owner;

export const summaryOf = (input: {
  readonly meeting: Meeting;
  readonly household: Household;
  readonly transcript: Transcript;
  readonly analysis: MeetingAnalysis;
  readonly ids: Pick<IdGenerator, "newDecisionId" | "newActionItemId" | "newMemoryId">;
  readonly now: Date;
}): MeetingSummary => {
  const { meeting, household, transcript, analysis, ids, now } = input;
  return {
    householdId: meeting.householdId,
    meetingId: meeting.id,
    summarizedAt: now,
    transcript,
    decisions: analysis.decisions.map((decision) => ({ id: ids.newDecisionId(), ...decision })),
    actionItems: analysis.actionItems.map((item) => ({
      id: ids.newActionItemId(),
      ...item,
      owner: ownerAmong(household, item.owner),
    })),
    memories: analysis.memories.map((memory) => ({ id: ids.newMemoryId(), ...memory })),
  };
};
