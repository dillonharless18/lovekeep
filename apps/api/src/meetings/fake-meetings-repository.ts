import { err, ok } from "@kin/shared";
import type { Meeting } from "./core";
import type { MeetingsRepository } from "./ports";

// Meetings in memory, in the order they started, with Postgres's rule of one
// Meeting in progress per Household.
export const makeFakeMeetingsRepository = () => {
  let meetings: readonly Meeting[] = [];
  const inProgressFor = (householdId: Meeting["householdId"]) =>
    meetings.find((meeting) => meeting.householdId === householdId && meeting.status === "in-progress");

  const repository: MeetingsRepository = {
    inProgressFor: async (householdId) => inProgressFor(householdId),
    // Checks and adds in one step, as Postgres's unique index does.
    add: async (meeting) => {
      if (inProgressFor(meeting.householdId)) return err("meeting-in-progress");
      meetings = [...meetings, meeting];
      return ok(undefined);
    },
    allFor: async (householdId) =>
      meetings
        .filter((meeting) => meeting.householdId === householdId)
        .toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime()),
    deleteFor: async (householdId) => {
      meetings = meetings.filter((meeting) => meeting.householdId !== householdId);
    },
  };

  return repository;
};
