import type { HouseholdId, JsonValue, MeetingId, MeetingView } from "@kin/shared";

// One Meeting the Household holds. It starts in progress; recording, upload
// and processing (tickets 09 and 11) take it further.
export type Meeting = {
  readonly id: MeetingId;
  readonly householdId: HouseholdId;
  readonly status: "in-progress";
  readonly startedAt: Date;
};

// Starting a Meeting while one is in progress joins that one, so two phones
// starting at once end up in the same Meeting.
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

export const toMeetingView = (meeting: Meeting): MeetingView => ({
  id: meeting.id,
  status: meeting.status,
  startedAt: meeting.startedAt.toISOString(),
});

// The Meetings' export section, oldest first.
export const toMeetingsExport = (meetings: readonly Meeting[]): JsonValue =>
  meetings.map(toMeetingView);
