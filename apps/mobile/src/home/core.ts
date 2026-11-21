import type { MeetingErrors, MeetingView, Result } from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type StartMeetingError = MeetingErrors["start"] | RequestFailure;

export type MeetingStartShown = "started" | "unreachable";

export const afterMeetingStarted = (
  result: Result<MeetingView, StartMeetingError>,
): MeetingStartShown | undefined => {
  if (result.ok) return "started";
  switch (result.error) {
    case "unreachable":
      return "unreachable";
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};
