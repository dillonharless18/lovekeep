import { err, ok } from "@kin/shared";
import type { Meeting } from "./core";
import type { MeetingsRepository } from "./ports";

export const makeFakeMeetingsRepository = () => {
  let meetings: readonly Meeting[] = [];
  const inProgressFor = (householdId: Meeting["householdId"]) =>
    meetings.find((meeting) => meeting.householdId === householdId && meeting.status === "in-progress");
  const storedMeeting = (householdId: Meeting["householdId"], meetingId: Meeting["id"]) =>
    meetings.find((meeting) => meeting.householdId === householdId && meeting.id === meetingId);

  const repository: MeetingsRepository = {
    inProgressFor: async (householdId) => inProgressFor(householdId),
    // No await between the check and the add: atomic, like Postgres's unique index.
    add: async (meeting) => {
      if (inProgressFor(meeting.householdId)) return err("meeting-in-progress");
      meetings = [...meetings, meeting];
      return ok(undefined);
    },
    find: async (householdId, meetingId) => storedMeeting(householdId, meetingId),
    addConsent: async (householdId, meetingId, consent) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting) throw new Error("Consent recorded for a Meeting that isn't stored");
      if (meeting.consent) return err("consent-already-recorded");
      meetings = meetings.map((candidate) => (candidate === meeting ? { ...meeting, consent } : candidate));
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
