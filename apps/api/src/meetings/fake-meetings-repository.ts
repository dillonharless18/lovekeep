import { err, ok, type Result } from "@lovekeep/shared";
import { afterProcessing, awaitsRecording, claimedForProcessing, countsTowardsTheDailyLimit, ended, holdsUploadSlot, isHeldUnder, mayClaimForProcessing, latestRevealOfEach, mayEnd, processingStalled, revealWithConsent, retried, uploaded, withNextUploadSlot, withRecordingDiscarded, type Meeting, type Reveal, withConsent } from "./core";
import type { MeetingsRepository } from "./ports";

export const makeFakeMeetingsRepository = () => {
  let meetings: readonly Meeting[] = [];
  let reveals: readonly (Reveal & { readonly meetingId: Meeting["id"]; readonly householdId: Meeting["householdId"] })[] = [];
  const addOrMoveForward = (meeting: Meeting, reveal: Reveal) => {
    const isSame = ({ meetingId, memberId }: Reveal & { readonly meetingId: Meeting["id"] }) => meetingId === meeting.id && memberId === reveal.memberId;
    const earlier = reveals.find(isSame);
    const givenAt = earlier && earlier.givenAt > reveal.givenAt ? earlier.givenAt : reveal.givenAt;
    reveals = [...reveals.filter((stored) => !isSame(stored)), { ...reveal, givenAt, meetingId: meeting.id, householdId: meeting.householdId }];
  };
  const inProgressFor = (householdId: Meeting["householdId"]) =>
    meetings.find((meeting) => meeting.householdId === householdId && meeting.status === "in-progress");
  const storedMeeting = (householdId: Meeting["householdId"], meetingId: Meeting["id"]) =>
    meetings.find((meeting) => meeting.householdId === householdId && meeting.id === meetingId);
  const allFor = (householdId: Meeting["householdId"]) =>
    meetings
      .filter((meeting) => meeting.householdId === householdId)
      .toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const isBarred = (meeting: Meeting, barredBy: readonly Meeting["status"][]) =>
    allFor(meeting.householdId).some(({ id, status }) => id !== meeting.id && barredBy.includes(status));
  const replace = (stored: Meeting, changed: Meeting) => {
    meetings = meetings.map((candidate) => (candidate === stored ? changed : candidate));
  };

  const addAtomically = (meeting: Meeting): Result<void, "meeting-in-progress"> => {
    if (inProgressFor(meeting.householdId)) return err("meeting-in-progress");
    meetings = [...meetings, meeting];
    return ok(undefined);
  };

  const repository: MeetingsRepository = {
    inProgressFor: async (householdId) => inProgressFor(householdId),
    latestFor: async (householdId) => allFor(householdId).at(-1),
    latestRevealsFor: async (householdId) =>
      latestRevealOfEach(reveals.filter((reveal) => reveal.householdId === householdId).map(({ memberId, givenAt }) => ({ memberId, givenAt }))),
    add: async (meeting) => addAtomically(meeting),
    find: async (householdId, meetingId) => storedMeeting(householdId, meetingId),
    addConsent: async (householdId, meetingId, consent, startersPhoneId) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting) throw new Error("Consent recorded for a Meeting that isn't stored");
      if (meeting.consent) return err("consent-already-recorded");
      if (meeting.status !== "in-progress") return err("meeting-not-in-progress");
      replace(meeting, withConsent(meeting, consent, startersPhoneId));
      addOrMoveForward(meeting, revealWithConsent(consent));
      return ok(undefined);
    },
    addReveal: async (householdId, meetingId, reveal) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting) throw new Error("Reveal recorded for a Meeting that isn't stored");
      if (meeting.status !== "in-progress") return err("meeting-not-in-progress");
      addOrMoveForward(meeting, reveal);
      return ok(undefined);
    },
    changeUploadSlot: async (householdId, meetingId, { heldNumber, ...nextSlot }) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting || !holdsUploadSlot(meeting, heldNumber)) return err("upload-slot-changed");
      replace(meeting, withNextUploadSlot(meeting, nextSlot));
      return ok(undefined);
    },
    discardRecording: async (householdId, meetingId, heldNumber) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting || !holdsUploadSlot(meeting, heldNumber)) return err("upload-slot-changed");
      replace(meeting, withRecordingDiscarded(meeting));
      return ok(undefined);
    },
    end: async (householdId, meetingId, now, unusedSlot) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting || !mayEnd(meeting, now, unusedSlot)) return err("not-endable");
      replace(meeting, ended(meeting));
      return ok(undefined);
    },
    markUploaded: async (householdId, meetingId, slotNumber, barredBy) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting) throw new Error("Upload confirmed for a Meeting that isn't stored");
      if (!awaitsRecording(meeting)) return err("meeting-not-in-progress");
      if (!holdsUploadSlot(meeting, slotNumber)) return err("upload-slot-changed");
      if (isBarred(meeting, barredBy)) return err("no-entitlement");
      replace(meeting, uploaded(meeting));
      return ok(undefined);
    },
    startProcessing: async (householdId, meetingId, lease) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting || !mayClaimForProcessing(meeting, lease.now)) return err("not-awaiting-processing");
      replace(meeting, claimedForProcessing(meeting, lease));
      return ok(undefined);
    },
    endProcessing: async (householdId, meetingId, lease, end) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting || !isHeldUnder(meeting, lease)) return err("not-processing");
      replace(meeting, afterProcessing(meeting, end));
      return ok(undefined);
    },
    retryProcessing: async (householdId, meetingId, barredBy) => {
      const meeting = storedMeeting(householdId, meetingId);
      if (!meeting || meeting.status !== "failed") return err("not-failed");
      if (isBarred(meeting, barredBy)) return err("no-entitlement");
      replace(meeting, retried(meeting));
      return ok(undefined);
    },
    stalledProcessing: async (now, limit) =>
      meetings
        .filter((meeting) => processingStalled(meeting, now))
        .toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
        .slice(0, limit),
    countTowardsTheDailyLimit: async (householdId, { since, upTo }) =>
      allFor(householdId).filter(
        (meeting) => countsTowardsTheDailyLimit(meeting) && meeting.startedAt >= since && (!upTo || meeting.startedAt <= upTo),
      ).length,
    newestPageFor: async (householdId, { statuses, before, limit }) =>
      allFor(householdId)
        .filter((meeting) => statuses.includes(meeting.status) && (!before || meeting.startedAt < before))
        .toReversed()
        .slice(0, limit),
    allFor: async (householdId) => allFor(householdId),
    deleteFor: async (householdId) => {
      meetings = meetings.filter((meeting) => meeting.householdId !== householdId);
      reveals = reveals.filter((reveal) => reveal.householdId !== householdId);
    },
  };

  return repository;
};
