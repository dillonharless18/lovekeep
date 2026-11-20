import {
  nextMeeting,
  type HouseholdId,
  type InviteDelivery,
  type JsonValue,
  type Language,
  type MeetingRecurrence,
  type Result,
  type UpcomingMeeting,
} from "@kin/shared";
import type { Household } from "../households/core";

// A Member the calendar invite goes to.
export type InviteRecipient = {
  readonly address: string;
  readonly name: string;
};

// The Household's Meeting Schedule: its recurrence, and the calendar invite
// that carries it. Each invite sent has a higher sequence than the last, so a
// calendar replaces the event rather than adding another.
export type MeetingSchedule = {
  readonly householdId: HouseholdId;
  readonly recurrence: MeetingRecurrence;
  readonly invite: {
    readonly sequence: number;
    // The Members holding the invite, as of the last one sent.
    readonly holders: readonly InviteRecipient[];
  };
};

// One email with an iCalendar invite: a request adds or updates the
// recurring event in each recipient's calendar; a cancel removes it.
export type CalendarInvite = {
  readonly method: "request" | "cancel";
  // The same for every invite of a Household's schedule.
  readonly uid: string;
  readonly sequence: number;
  readonly recurrence: MeetingRecurrence;
  readonly to: readonly InviteRecipient[];
  readonly language: Language;
  readonly sentAt: Date;
  // For the email's text: the next Meeting, if there is one.
  readonly next?: UpcomingMeeting;
};

export const inviteUidFor = (householdId: HouseholdId) => `meeting-schedule-${householdId}@kin`;

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// Every Member with an email, in the Household's order.
export const recipientsOf = (household: Household): readonly InviteRecipient[] =>
  household.members.flatMap(({ name, email }) => (email ? [{ address: email, name }] : []));

const inviteOf = (input: {
  readonly method: CalendarInvite["method"];
  readonly household: Household;
  readonly recurrence: MeetingRecurrence;
  readonly sequence: number;
  readonly to: readonly InviteRecipient[];
  readonly now: Date;
}): CalendarInvite => {
  const next = nextMeeting(input.recurrence, input.now);
  return {
    method: input.method,
    uid: inviteUidFor(input.household.id),
    sequence: input.sequence,
    recurrence: input.recurrence,
    to: input.to,
    language: input.household.language,
    sentAt: input.now,
    ...(next ? { next } : {}),
  };
};

// What a change to the recurrence comes to: the schedule to keep, and the
// invites to send. Every Member with an email gets the updated invite; anyone
// who held it but has no email in the Household any more gets a cancel.
export type ScheduleChange = {
  readonly schedule: MeetingSchedule;
  readonly invites: readonly CalendarInvite[];
};

export const afterRecurrenceChanged = (input: {
  readonly household: Household;
  readonly existing: MeetingSchedule | undefined;
  readonly recurrence: MeetingRecurrence;
  readonly now: Date;
}): ScheduleChange => {
  const { household, existing, recurrence, now } = input;
  const recipients = recipientsOf(household);
  const dropped = (existing?.invite.holders ?? []).filter(
    (holder) => !recipients.some(({ address }) => sameAddress(address, holder.address)),
  );
  const sequence = existing ? existing.invite.sequence + 1 : 0;
  const send = (method: CalendarInvite["method"], to: readonly InviteRecipient[]) =>
    to.length > 0 ? [inviteOf({ method, household, recurrence, sequence, to, now })] : [];

  return {
    schedule: { householdId: household.id, recurrence, invite: { sequence, holders: recipients } },
    invites: [...send("request", recipients), ...send("cancel", dropped)],
  };
};

// When the Household is deleted, everyone holding the invite gets a cancel,
// so its Meetings leave their calendars too.
export const cancellationOnDeletion = (
  schedule: MeetingSchedule,
  household: Household,
  now: Date,
): CalendarInvite | undefined =>
  schedule.invite.holders.length > 0
    ? inviteOf({
        method: "cancel",
        household,
        recurrence: schedule.recurrence,
        sequence: schedule.invite.sequence + 1,
        to: schedule.invite.holders,
        now,
      })
    : undefined;

// Whether the invites for a change went out: the request matters, since it
// reaches the Members the Household has now.
export const deliveryOf = (
  invites: readonly CalendarInvite[],
  results: readonly Result<void, "not-sent">[],
): InviteDelivery => {
  if (invites.length === 0) return "no-recipients";
  return results.every(({ ok }) => ok) ? "sent" : "not-sent";
};

// The schedule's export section: everything kept for it.
export const toScheduleExport = (schedule: MeetingSchedule): JsonValue => ({
  cadence: schedule.recurrence.rule.cadence,
  time: schedule.recurrence.rule.time,
  timeZone: schedule.recurrence.rule.timeZone,
  firstOn: schedule.recurrence.rule.firstOn,
  changes: schedule.recurrence.changes.map((change) => ({ ...change })),
  invite: {
    sequence: schedule.invite.sequence,
    sentTo: schedule.invite.holders.map(({ address, name }) => ({ address, name })),
  },
});
