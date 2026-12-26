import type { MeetingErrors, MeetingId, MeetingView, MemberId, OtherPhoneError, Result } from "@lovekeep/shared";
import { isOnAnotherPhone } from "../meetings/held-elsewhere";
import type { RequestFailure } from "../session/core";

export type RecordConsentError = MeetingErrors["recordConsent"] | RequestFailure;

export const everyoneConfirmed = (
  members: readonly { readonly id: MemberId }[],
  confirmed: ReadonlySet<MemberId>,
): boolean => members.every((member) => confirmed.has(member.id));

export const confirmationToggled = (
  confirmed: ReadonlySet<MemberId>,
  member: MemberId,
): ReadonlySet<MemberId> => {
  const next = new Set(confirmed);
  if (next.has(member)) next.delete(member);
  else next.add(member);
  return next;
};

export type ConsentOutcome =
  | { readonly kind: "recorded"; readonly recordingMember: string }
  | { readonly kind: "unreachable" }
  | { readonly kind: "meeting-not-found" }
  | { readonly kind: "meeting-not-in-progress" }
  | { readonly kind: OtherPhoneError };

const recordingMemberOf = (meeting: MeetingView): string => {
  const recording = meeting.consent?.members.find(
    (member) => member.id === meeting.consent?.recordingMemberId,
  );
  if (!recording) throw new Error("Recorded Consent names its Recording Member");
  return recording.name;
};

export const afterConsent = (
  result: Result<MeetingView, RecordConsentError>,
): ConsentOutcome | undefined => {
  if (result.ok) return { kind: "recorded", recordingMember: recordingMemberOf(result.value) };
  switch (result.error) {
    case "unreachable":
      return { kind: "unreachable" };
    case "meeting-not-found":
      return { kind: "meeting-not-found" };
    case "meeting-not-in-progress":
      return { kind: "meeting-not-in-progress" };
    case "on-partners-phone":
    case "on-your-other-phone":
      return { kind: result.error };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};

export type ConsentStage =
  | { readonly kind: "ended"; readonly message: "consent.meetingNotFound" | "consent.meetingNotInProgress" }
  | { readonly kind: "held-elsewhere"; readonly error: OtherPhoneError }
  | { readonly kind: "recorded"; readonly meetingId: MeetingId }
  | { readonly kind: "asking"; readonly meetingId: MeetingId; readonly unreachable: boolean };

export const consentStage = (meetingId: MeetingId | undefined, outcome: ConsentOutcome | undefined): ConsentStage => {
  if (!meetingId || outcome?.kind === "meeting-not-found") return { kind: "ended", message: "consent.meetingNotFound" };
  if (outcome?.kind === "meeting-not-in-progress") return { kind: "ended", message: "consent.meetingNotInProgress" };
  if (outcome && isOnAnotherPhone(outcome.kind)) {
    return { kind: "held-elsewhere", error: outcome.kind };
  }
  if (outcome?.kind === "recorded") return { kind: "recorded", meetingId };
  return { kind: "asking", meetingId, unreachable: outcome?.kind === "unreachable" };
};
