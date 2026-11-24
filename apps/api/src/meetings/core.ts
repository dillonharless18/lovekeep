import type {
  ConsentView,
  HouseholdId,
  JsonValue,
  MeetingId,
  MeetingStatus,
  MeetingView,
  MemberId,
  RecordingMemberError,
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

export const UPLOAD_SLOT_LIFETIME_MS = 15 * 60_000;

const recordingMemberRefusal = (meeting: Meeting, member: MemberId): RecordingMemberError | undefined => {
  if (!meeting.consent) return "consent-missing";
  if (meeting.consent.recordingMemberId !== member) return "not-recording-member";
  return undefined;
};

export type UploadSlotDecision =
  | { readonly kind: "issue"; readonly expiresAt: Date }
  | { readonly kind: "refused"; readonly reason: RecordingMemberError | "meeting-not-in-progress" };

export const decideUploadSlot = (input: {
  readonly meeting: Meeting;
  readonly member: MemberId;
  readonly now: Date;
}): UploadSlotDecision => {
  const { meeting, member, now } = input;
  const refusal = recordingMemberRefusal(meeting, member);
  if (refusal) return { kind: "refused", reason: refusal };
  if (meeting.status !== "in-progress") return { kind: "refused", reason: "meeting-not-in-progress" };
  return { kind: "issue", expiresAt: new Date(now.getTime() + UPLOAD_SLOT_LIFETIME_MS) };
};

export type UploadConfirmation =
  | { readonly kind: "mark-uploaded"; readonly uploaded: Meeting }
  | { readonly kind: "already-uploaded" }
  | { readonly kind: "refused"; readonly reason: RecordingMemberError | "audio-not-uploaded" };

export const decideUploadConfirmation = (input: {
  readonly meeting: Meeting;
  readonly member: MemberId;
  readonly audioStored: boolean;
}): UploadConfirmation => {
  const { meeting, member, audioStored } = input;
  const refusal = recordingMemberRefusal(meeting, member);
  if (refusal) return { kind: "refused", reason: refusal };
  if (meeting.status !== "in-progress") return { kind: "already-uploaded" };
  if (!audioStored) return { kind: "refused", reason: "audio-not-uploaded" };
  return { kind: "mark-uploaded", uploaded: { ...meeting, status: "uploaded" } };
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
