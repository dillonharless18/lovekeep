import type { MeetingErrors, MeetingId, MeetingView, Result } from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type StartMeetingError = MeetingErrors["start"] | RequestFailure;

export type MeetingStartShown =
  | { readonly kind: "needs-consent"; readonly meetingId: MeetingId }
  | { readonly kind: "started" }
  | { readonly kind: "unreachable" };

export const afterMeetingStarted = (
  result: Result<MeetingView, StartMeetingError>,
): MeetingStartShown | undefined => {
  if (result.ok) {
    return result.value.consent ? { kind: "started" } : { kind: "needs-consent", meetingId: result.value.id };
  }
  switch (result.error) {
    case "unreachable":
      return { kind: "unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};
