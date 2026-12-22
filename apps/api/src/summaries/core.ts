import {
  err,
  ok,
  type ActionItemView,
  type DecisionView,
  type HouseholdId,
  type JsonValue,
  type MeetingId,
  type MemoryView,
  type Result,
  type SummaryView,
  type Transcript,
} from "@kin/shared";
import type { Meeting } from "../meetings/core";

export type Decision = DecisionView;
export type ActionItem = ActionItemView;
export type Memory = MemoryView;

export type MeetingSummary = {
  readonly householdId: HouseholdId;
  readonly meetingId: MeetingId;
  readonly summarizedAt: Date;
  readonly transcript: Transcript;
  readonly decisions: readonly Decision[];
  readonly actionItems: readonly ActionItem[];
  readonly memories: readonly Memory[];
};

export type MeetingActionItems = {
  readonly meetingId: MeetingId;
  readonly startedAt: Date;
  readonly actionItems: readonly ActionItem[];
};

export const shownSummary = (
  meeting: Meeting,
  summary: MeetingSummary | undefined,
): Result<MeetingSummary, "not-summarized"> =>
  meeting.status === "summarized" && summary ? ok(summary) : err("not-summarized");

export const toSummaryView = (meeting: Meeting, summary: MeetingSummary): SummaryView => ({
  meetingId: summary.meetingId,
  startedAt: meeting.startedAt.toISOString(),
  decisions: summary.decisions,
  actionItems: summary.actionItems,
  memories: summary.memories,
});

export const toSummariesExport = (summaries: readonly MeetingSummary[]): JsonValue =>
  summaries.map((summary) => ({
    meetingId: summary.meetingId,
    summarizedAt: summary.summarizedAt.toISOString(),
    transcript: { segments: [...summary.transcript.segments] },
    decisions: [...summary.decisions],
    actionItems: [...summary.actionItems],
    memories: [...summary.memories],
  }));
