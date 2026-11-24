import type {
  ConsentView,
  HouseholdId,
  JsonValue,
  MeetingId,
  MeetingStatus,
  MeetingView,
  MemberId,
} from "@kin/shared";

export type ConsentingMember = {
  readonly id: MemberId;
  readonly name: string;
};

export type Consent = {
  readonly givenAt: Date;
  readonly recordingMemberId: MemberId;
  readonly members: readonly ConsentingMember[];
};

export type Meeting = {
  readonly id: MeetingId;
  readonly householdId: HouseholdId;
  readonly status: MeetingStatus;
  readonly startedAt: Date;
  readonly consent?: Consent;
};

export type MeetingStart =
  | { readonly kind: "start"; readonly meeting: Meeting }
  | { readonly kind: "join"; readonly meeting: Meeting };

export const startUnscheduledMeeting = (input: {
  readonly inProgress: Meeting | undefined;
  readonly id: MeetingId;
  readonly householdId: HouseholdId;
  readonly now: Date;
}): MeetingStart =>
  input.inProgress
    ? { kind: "join", meeting: input.inProgress }
    : {
        kind: "start",
        meeting: { id: input.id, householdId: input.householdId, status: "in-progress", startedAt: input.now },
      };

export type ConsentRecording =
  | { readonly kind: "record"; readonly consent: Consent }
  | { readonly kind: "already-recorded"; readonly consent: Consent }
  | { readonly kind: "not-in-progress" };

export const recordConsent = (input: {
  readonly meeting: Meeting;
  readonly members: readonly ConsentingMember[];
  readonly recordingMemberId: MemberId;
  readonly now: Date;
}): ConsentRecording => {
  if (input.meeting.consent) return { kind: "already-recorded", consent: input.meeting.consent };
  if (input.meeting.status !== "in-progress") return { kind: "not-in-progress" };
  return {
    kind: "record",
    consent: {
      givenAt: input.now,
      recordingMemberId: input.recordingMemberId,
      members: input.members.map(({ id, name }) => ({ id, name })),
    },
  };
};

export const toConsentView = (consent: Consent): ConsentView => ({
  givenAt: consent.givenAt.toISOString(),
  recordingMemberId: consent.recordingMemberId,
  members: consent.members.map(({ id, name }) => ({ id, name })),
});

export const toMeetingView = (meeting: Meeting): MeetingView => ({
  id: meeting.id,
  status: meeting.status,
  startedAt: meeting.startedAt.toISOString(),
  consent: meeting.consent ? toConsentView(meeting.consent) : null,
});

export const toMeetingsExport = (meetings: readonly Meeting[]): JsonValue =>
  meetings.map(toMeetingView);
