import { err, ok } from "@kin/shared";
import type { Meeting } from "./core";
import type { MeetingsRepository } from "./ports";

export const makeFakeMeetingsRepository = () => {
  let meetings: readonly Meeting[] = [];
  const inProgressFor = (householdId: Meeting["householdId"]) =>
    meetings.find((meeting) => meeting.householdId === householdId && meeting.status === "in-progress");
  const storedMeeting = (householdId: Meeting["householdId"], meetingId: Meeting["id"]) =>
    meetings.find((meeting) => meeting.householdId === householdId && meeting.id === meetingId);
  const allFor = (householdId: Meeting["householdId"]) =>
    meetings
      .filter((meeting) => meeting.householdId === householdId)
      .toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const replace = (stored: Meeting, changed: Meeting) => {
    meetings = meetings.map((candidate) => (candidate === stored ? changed : candidate));
  };

  const repository: MeetingsRepository = {
    inProgressFor: async (householdId) => inProgressFor(householdId),
    latestFor: async (householdId) => allFor(householdId).at(-1),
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
      if (meeting.status !== "in-progress") return err("meeting-not-in-progress");
      replace(meeting, { ...meeting, consent });
      return ok(undefined);
    },
    markUploaded: async (householdId, meetingId, audioVersion) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting) throw new Error("Upload confirmed for a Meeting that isn't stored");
      if (meeting.status !== "in-progress") return err("meeting-not-in-progress");
      replace(meeting, { ...meeting, status: "uploaded", audioVersion });
      return ok(undefined);
    },
    startProcessing: async (householdId, meetingId) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (meeting?.status !== "uploaded") return err("not-awaiting-processing");
      replace(meeting, { ...meeting, status: "processing" });
      return ok(undefined);
    },
    endProcessing: async (householdId, meetingId, end) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (meeting?.status !== "processing") return err("not-processing");
      replace(meeting, end.status === "failed" ? { ...meeting, status: "failed", failureReason: end.reason } : { ...meeting, status: end.status });
      return ok(undefined);
    },
    countStartedSince: async (householdId, since) =>
      allFor(householdId).filter((meeting) => meeting.startedAt >= since).length,
    allFor: async (householdId) => allFor(householdId),
    deleteFor: async (householdId) => {
      meetings = meetings.filter((meeting) => meeting.householdId !== householdId);
    },
  };

  return repository;
};
