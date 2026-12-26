import {
  err,
  ok,
  type ActionItemId,
  type ActionItemView,
  type DecisionView,
  type HouseholdId,
  type JsonValue,
  type MeetingId,
  type MemberId,
  type MemoryView,
  type Result,
  type SummaryView,
  type Transcript,
} from "@lovekeep/shared";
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

export type ChosenOwner = {
  readonly id: ActionItemId;
  readonly memberId: MemberId;
};

export const withChosenOwners = (
  actionItems: readonly ActionItem[],
  chosenOwners: readonly ChosenOwner[],
): readonly ActionItem[] => {
  const chosen = new Map(chosenOwners.map(({ id, memberId }) => [id, memberId]));
  return actionItems.map((actionItem) => {
    const memberId = chosen.get(actionItem.id);
    return memberId ? { ...actionItem, owner: { kind: "member", memberId } } : actionItem;
  });
};

export const shownSummary = (
  meeting: Meeting,
  summary: MeetingSummary | undefined,
): Result<MeetingSummary, "not-summarized"> =>
  meeting.status === "summarized" && summary ? ok(summary) : err("not-summarized");

export const toSummaryView = (
  meeting: Meeting,
  summary: MeetingSummary,
  chosenOwners: readonly ChosenOwner[],
): SummaryView => ({
  meetingId: summary.meetingId,
  startedAt: meeting.startedAt.toISOString(),
  decisions: summary.decisions,
  actionItems: withChosenOwners(summary.actionItems, chosenOwners),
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
