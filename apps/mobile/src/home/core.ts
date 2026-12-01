import type { MeetingErrors, MeetingId, MeetingView, Result } from "@kin/shared";
import { isUploadedOrLater, type GetMeetingError } from "../recording/core";
import type { RequestFailure } from "../session/core";

export type StartMeetingError = MeetingErrors["start"] | RequestFailure;

export type MeetingStartShown =
  | { readonly kind: "needs-consent"; readonly meetingId: MeetingId }
  | { readonly kind: "started"; readonly meetingId: MeetingId }
  | { readonly kind: "uploaded" }
  | { readonly kind: "too-many-meetings-today" }
  | { readonly kind: "unreachable" };

const meetingShown = (meeting: MeetingView): MeetingStartShown => {
  if (isUploadedOrLater(meeting.status)) return { kind: "uploaded" };
  return meeting.consent ? { kind: "started", meetingId: meeting.id } : { kind: "needs-consent", meetingId: meeting.id };
};

export const meetingIdShown = (shown: MeetingStartShown | undefined): MeetingId | undefined =>
  shown?.kind === "needs-consent" || shown?.kind === "started" ? shown.meetingId : undefined;

export const afterMeetingLoaded = (result: Result<MeetingView, GetMeetingError>): MeetingStartShown | undefined =>
  result.ok ? meetingShown(result.value) : undefined;

export const afterMeetingStarted = (
  result: Result<MeetingView, StartMeetingError>,
): MeetingStartShown | undefined => {
  if (result.ok) return meetingShown(result.value);
  switch (result.error) {
    case "unreachable":
      return { kind: "unreachable" };
    case "too-many-meetings-today":
      return { kind: "too-many-meetings-today" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};
