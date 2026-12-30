import {
  keepsAudioAfter,
  localDateOf,
  MAX_AUDIO_BYTES,
  type ActionItemId,
  type ActionItemOwner,
  type DecisionId,
  type Language,
  type LocalDate,
  type MeetingAnalysis,
  type MeetingId,
  type MemberId,
  type MemberName,
  type MemoryId,
  type ProcessingFailureReason,
  type Transcript,
  translations,
} from "@lovekeep/shared";
import { isMemberOf, type Household } from "../households/core";
import {
  attemptsExhausted,
  isSummarized,
  mayClaimForProcessing,
  processingLease,
  type Meeting,
  type ProcessingLease,
} from "../meetings/core";
import type { HouseholdReminderRequest, PushNotification } from "../reminders/core";
import type { MeetingSummary } from "../summaries/core";

export const AUDIO_READ_LIFETIME_MS = 15 * 60_000;

export type AnalyzedMember = { readonly id: MemberId; readonly name: MemberName };

export type ProcessingStart =
  | { readonly kind: "skip" }
  | { readonly kind: "delete-leftover-audio" }
  | { readonly kind: "give-up"; readonly lease: ProcessingLease }
  | {
      readonly kind: "start";
      readonly household: Household;
      readonly meeting: Meeting;
      readonly members: readonly AnalyzedMember[];
      readonly meetingDate: LocalDate;
      readonly readSlotExpiresAt: Date;
      readonly lease: ProcessingLease;
    };

export const decideProcessingStart = (input: {
  readonly household: Household | undefined;
  readonly meeting: Meeting | undefined;
  readonly now: Date;
}): ProcessingStart => {
  const { household, meeting, now } = input;
  if (!household || !meeting) return { kind: "skip" };
  if (isSummarized(meeting)) return { kind: "delete-leftover-audio" };
  if (!mayClaimForProcessing(meeting, now)) return { kind: "skip" };
  if (attemptsExhausted(meeting)) return { kind: "give-up", lease: processingLease(now) };
  return {
    kind: "start",
    household,
    meeting,
    members: household.members.map(({ id, name }) => ({ id, name })),
    meetingDate: localDateOf(meeting.startedAt, household.timeZone),
    readSlotExpiresAt: new Date(now.getTime() + AUDIO_READ_LIFETIME_MS),
    lease: processingLease(now),
  };
};

export type ProcessingFailure = {
  readonly reason: ProcessingFailureReason;
  readonly audio: "keep" | "delete";
};

export const processingFailure = (reason: ProcessingFailureReason): ProcessingFailure => ({
  reason,
  audio: keepsAudioAfter(reason) ? "keep" : "delete",
});

type SizedAudio = { readonly sizeBytes: number };

export type AudioCheck<Audio extends SizedAudio> =
  | { readonly kind: "transcribe"; readonly audio: Audio }
  | { readonly kind: "fail"; readonly failure: ProcessingFailure };

const failingWith = (reason: ProcessingFailureReason) => ({ kind: "fail", failure: processingFailure(reason) }) as const;

export const checkAudio = <Audio extends SizedAudio>(audio: Audio | undefined): AudioCheck<Audio> => {
  if (!audio) return failingWith("audio-missing");
  if (audio.sizeBytes === 0) return failingWith("audio-empty");
  if (audio.sizeBytes > MAX_AUDIO_BYTES) return failingWith("audio-too-large");
  return { kind: "transcribe", audio };
};

export type SummaryItemIds = {
  readonly decisions: readonly DecisionId[];
  readonly actionItems: readonly ActionItemId[];
  readonly memories: readonly MemoryId[];
};

const withIds = <T, Id>(items: readonly T[], ids: readonly Id[]) =>
  items.map((item, index) => {
    const id = ids[index];
    if (id === undefined) throw new Error("Each Summary item has an id");
    return { id, ...item };
  });

const isKnownOwner = (household: Household, transcript: Transcript, owner: ActionItemOwner) =>
  owner.kind === "member"
    ? isMemberOf(household, owner.memberId)
    : transcript.segments.some(({ speaker }) => speaker === owner.speaker);

const ownerAmong = (household: Household, transcript: Transcript, owner: ActionItemOwner | null): ActionItemOwner | null =>
  owner && isKnownOwner(household, transcript, owner) ? owner : null;

export const summaryOf = (input: {
  readonly meeting: Meeting;
  readonly household: Household;
  readonly transcript: Transcript;
  readonly analysis: MeetingAnalysis;
  readonly ids: SummaryItemIds;
  readonly now: Date;
}): MeetingSummary => {
  const { meeting, household, transcript, analysis, ids, now } = input;
  return {
    householdId: meeting.householdId,
    meetingId: meeting.id,
    summarizedAt: now,
    transcript,
    decisions: withIds(analysis.decisions, ids.decisions),
    actionItems: withIds(analysis.actionItems, ids.actionItems).map((item) => ({
      ...item,
      owner: ownerAmong(household, transcript, item.owner),
    })),
    memories: withIds(analysis.memories, ids.memories),
  };
};

export const summaryReadyReminderKey = (meetingId: MeetingId) => `summary-ready:${meetingId}`;

export const summaryReadyNotification = (language: Language, meetingId: MeetingId): PushNotification => {
  const strings = translations[language].notifications;
  return { title: strings.summaryReadyTitle, body: strings.summaryReadyBody, opens: { kind: "summary", meetingId } };
};

export const summaryReadyReminder = (input: {
  readonly household: Household;
  readonly meetingId: MeetingId;
  readonly now: Date;
}): HouseholdReminderRequest => ({
  key: summaryReadyReminderKey(input.meetingId),
  dueAt: input.now,
  notification: summaryReadyNotification(input.household.language, input.meetingId),
});
