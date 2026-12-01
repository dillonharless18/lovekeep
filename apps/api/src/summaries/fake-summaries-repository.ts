import type { HouseholdId } from "@kin/shared";
import type { MeetingSummary } from "./core";
import type { SummariesRepository } from "./ports";

export const makeFakeSummariesRepository = (): SummariesRepository => {
  let summaries: readonly MeetingSummary[] = [];
  const allFor = (householdId: HouseholdId) =>
    summaries
      .filter((summary) => summary.householdId === householdId)
      .toSorted((one, other) => one.summarizedAt.getTime() - other.summarizedAt.getTime());

  return {
    save: async (summary) => {
      if (summaries.some(({ meetingId }) => meetingId === summary.meetingId)) return;
      summaries = [...summaries, summary];
    },
    find: async (householdId, meetingId) =>
      summaries.find((summary) => summary.householdId === householdId && summary.meetingId === meetingId),
    allFor: async (householdId) => allFor(householdId),
    deleteFor: async (householdId) => {
      summaries = summaries.filter((summary) => summary.householdId !== householdId);
    },
  };
};
