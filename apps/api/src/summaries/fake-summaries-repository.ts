import { err, ok, type HouseholdId } from "@kin/shared";
import type { MeetingsRepository } from "../meetings/ports";
import type { MeetingSummary } from "./core";
import type { SummariesRepository } from "./ports";

export const makeFakeSummariesRepository = (deps: {
  readonly meetingsRepository: Pick<MeetingsRepository, "find">;
}): SummariesRepository => {
  let summaries: readonly MeetingSummary[] = [];
  const allFor = (householdId: HouseholdId) =>
    summaries
      .filter((summary) => summary.householdId === householdId)
      .toSorted((one, other) => one.summarizedAt.getTime() - other.summarizedAt.getTime());

  return {
    save: async (summary) => {
      if (!(await deps.meetingsRepository.find(summary.householdId, summary.meetingId))) return err("household-gone");
      if (summaries.some(({ meetingId }) => meetingId === summary.meetingId)) return ok(undefined);
      summaries = [...summaries, summary];
      return ok(undefined);
    },
    find: async (householdId, meetingId) =>
      summaries.find((summary) => summary.householdId === householdId && summary.meetingId === meetingId),
    allFor: async (householdId) => allFor(householdId),
    deleteFor: async (householdId) => {
      summaries = summaries.filter((summary) => summary.householdId !== householdId);
    },
  };
};
