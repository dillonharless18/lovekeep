import { err, ok, type HouseholdId } from "@lovekeep/shared";
import { isHeldUnder, isSummarized } from "../meetings/core";
import type { MeetingsRepository } from "../meetings/ports";
import type { MeetingActionItems, MeetingSummary } from "./core";
import type { SummariesRepository } from "./ports";

export const makeFakeSummariesRepository = (deps: {
  readonly meetingsRepository: Pick<MeetingsRepository, "find">;
}): SummariesRepository => {
  let summaries: readonly MeetingSummary[] = [];
  const isOfStoredMeeting = async (summary: MeetingSummary) =>
    (await deps.meetingsRepository.find(summary.householdId, summary.meetingId)) !== undefined;
  const held = async () => {
    const kept: MeetingSummary[] = [];
    for (const summary of summaries) if (await isOfStoredMeeting(summary)) kept.push(summary);
    summaries = kept;
    return summaries;
  };
  const allFor = async (householdId: HouseholdId) =>
    (await held())
      .filter((summary) => summary.householdId === householdId)
      .toSorted((one, other) => one.summarizedAt.getTime() - other.summarizedAt.getTime());

  return {
    save: async (summary, lease) => {
      if ((await held()).some(({ meetingId }) => meetingId === summary.meetingId)) return ok(undefined);
      const meeting = await deps.meetingsRepository.find(summary.householdId, summary.meetingId);
      if (!meeting) return err("household-gone");
      if (!isHeldUnder(meeting, lease)) return err("lease-lost");
      summaries = [...summaries, summary];
      return ok(undefined);
    },
    find: async (householdId, meetingId) =>
      (await held()).find((summary) => summary.householdId === householdId && summary.meetingId === meetingId),
    allFor,
    actionItemsFor: async (householdId) => {
      const byMeeting: MeetingActionItems[] = [];
      for (const summary of await allFor(householdId)) {
        const meeting = await deps.meetingsRepository.find(householdId, summary.meetingId);
        if (!meeting || !isSummarized(meeting)) continue;
        byMeeting.push({ meetingId: meeting.id, startedAt: meeting.startedAt, actionItems: summary.actionItems });
      }
      return byMeeting;
    },
    deleteFor: async (householdId) => {
      summaries = summaries.filter((summary) => summary.householdId !== householdId);
    },
  };
};
