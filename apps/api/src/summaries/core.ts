import type {
  ActionItemView,
  DecisionView,
  HouseholdId,
  JsonValue,
  MeetingId,
  MemoryView,
  Transcript,
} from "@kin/shared";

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

export const toSummariesExport = (summaries: readonly MeetingSummary[]): JsonValue =>
  summaries.map((summary) => ({
    meetingId: summary.meetingId,
    summarizedAt: summary.summarizedAt.toISOString(),
    transcript: { segments: [...summary.transcript.segments] },
    decisions: [...summary.decisions],
    actionItems: [...summary.actionItems],
    memories: [...summary.memories],
  }));
