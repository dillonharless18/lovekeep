import {
  DAY_MS,
  nextMeeting,
  type HouseholdId,
  type InviteDelivery,
  type JsonValue,
  type Language,
  type MemberId,
  type MeetingRecurrence,
  type Result,
  type TimeZone,
  type UpcomingMeeting,
} from "@lovekeep/shared";
import { isDeepStrictEqual } from "node:util";
import { linkedIdentities, type Household } from "../households/core";
import type { Identity } from "../sessions/core";

export const INVITE_RECIPIENTS_PER_DAY = 20;

export type InviteRecipient = {
  readonly address: string;
  readonly name: string;
};

export type InviteSend = {
  readonly at: Date;
  readonly recipients: number;
};

export type InviteReservation = {
  readonly send: InviteSend;
  readonly since: Date;
  readonly allows: (sendsSince: readonly InviteSend[]) => boolean;
};

export type MeetingSchedule = {
  readonly householdId: HouseholdId;
  readonly recurrence: MeetingRecurrence;
  readonly invite: {
    readonly sequence: number;
    readonly holders: readonly InviteRecipient[];
    readonly upToDate: boolean;
    readonly timeZone: TimeZone;
  };
};

export type CalendarInvite = {
  readonly method: "request" | "cancel";
  readonly uid: string;
  readonly sequence: number;
  readonly recurrence: MeetingRecurrence;
  readonly timeZone: TimeZone;
  readonly to: readonly InviteRecipient[];
  readonly language: Language;
  readonly sentAt: Date;
  readonly next?: UpcomingMeeting;
};

export type InvitePlan = {
  readonly unchanged?: true;
  readonly sequence: number;
  readonly request?: CalendarInvite;
  readonly cancel?: CalendarInvite;
};

export type InviteOutcome =
  | { readonly kind: "over-budget" }
  | {
      readonly kind: "sent";
      readonly request?: Result<void, "not-sent">;
      readonly cancel?: Result<void, "not-sent">;
    };

export const inviteUidFor = (householdId: HouseholdId) => `meeting-schedule-${householdId}@lovekeep`;

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const includes = (recipients: readonly InviteRecipient[], { address }: InviteRecipient) =>
  recipients.some((recipient) => sameAddress(recipient.address, address));

const invitedMembersOf = (household: Household) =>
  household.members.flatMap(({ id, name, email }) => (email ? [{ id, name, email }] : []));

export const recipientsOf = (household: Household): readonly InviteRecipient[] =>
  invitedMembersOf(household).map(({ name, email }) => ({ address: email, name }));

const membersSent = (household: Household, delivery: InviteDelivery): readonly MemberId[] =>
  delivery === "sent" ? invitedMembersOf(household).map(({ id }) => id) : [];

const inviteOf = (input: {
  readonly method: CalendarInvite["method"];
  readonly household: Household;
  readonly recurrence: MeetingRecurrence;
  readonly timeZone: TimeZone;
  readonly sequence: number;
  readonly to: readonly InviteRecipient[];
  readonly now: Date;
}): CalendarInvite => {
  const next = nextMeeting(input.recurrence, input.timeZone, input.now);
  return {
    method: input.method,
    uid: inviteUidFor(input.household.id),
    sequence: input.sequence,
    recurrence: input.recurrence,
    timeZone: input.timeZone,
    to: input.to,
    language: input.household.language,
    sentAt: input.now,
    ...(next ? { next } : {}),
  };
};

const recipientCount = ({ request, cancel }: Pick<InvitePlan, "request" | "cancel">) =>
  (request?.to.length ?? 0) + (cancel?.to.length ?? 0);

export const reservationFor = (
  plan: Pick<InvitePlan, "request" | "cancel">,
  now: Date,
): InviteReservation | undefined => {
  const recipients = recipientCount(plan);
  if (recipients === 0) return undefined;
  return {
    send: { at: now, recipients },
    since: new Date(now.getTime() - DAY_MS),
    allows: (sendsSince) =>
      sendsSince.reduce((total, send) => total + send.recipients, 0) + recipients <= INVITE_RECIPIENTS_PER_DAY,
  };
};

const heldAs = ({ address, name }: InviteRecipient) => JSON.stringify([address.toLowerCase(), name]);

const holdsTheSame = (holders: readonly InviteRecipient[], recipients: readonly InviteRecipient[]) =>
  isDeepStrictEqual(holders.map(heldAs).sort(), recipients.map(heldAs).sort());

const inviteStillHolds = (
  existing: MeetingSchedule,
  household: Household,
  recurrence: MeetingRecurrence,
  recipients: readonly InviteRecipient[],
): boolean =>
  existing.invite.upToDate &&
  existing.invite.timeZone === household.timeZone &&
  isDeepStrictEqual(existing.recurrence, recurrence) &&
  holdsTheSame(existing.invite.holders, recipients);

export const invitesFor = (input: {
  readonly household: Household;
  readonly existing: MeetingSchedule | undefined;
  readonly recurrence: MeetingRecurrence;
  readonly now: Date;
}): InvitePlan => {
  const { household, existing, recurrence, now } = input;
  const recipients = recipientsOf(household);
  if (existing && inviteStillHolds(existing, household, recurrence, recipients)) {
    return { unchanged: true, sequence: existing.invite.sequence };
  }
  const dropped = (existing?.invite.holders ?? []).filter((holder) => !includes(recipients, holder));
  const sequence = existing ? existing.invite.sequence + 1 : 0;
  const event = { household, sequence, now };
  const request =
    recipients.length > 0
      ? inviteOf({ ...event, method: "request", recurrence, timeZone: household.timeZone, to: recipients })
      : undefined;
  const cancel =
    existing && dropped.length > 0
      ? inviteOf({ ...event, method: "cancel", recurrence: existing.recurrence, timeZone: existing.invite.timeZone, to: dropped })
      : undefined;
  return { sequence, ...(request ? { request } : {}), ...(cancel ? { cancel } : {}) };
};

const holdersAfter = (
  before: readonly InviteRecipient[],
  { request, unchanged }: InvitePlan,
  outcome: InviteOutcome,
): readonly InviteRecipient[] => {
  if (unchanged) return before;
  if (!request) return [];
  return outcome.kind === "sent" && outcome.request?.ok
    ? request.to
    : before.filter((holder) => includes(request.to, holder));
};

const deliveryOf = (plan: InvitePlan, outcome: InviteOutcome): InviteDelivery => {
  if (plan.unchanged) return "unchanged";
  if (!plan.request) return "no-recipients";
  if (outcome.kind === "over-budget") return "over-budget";
  return outcome.request?.ok ? "sent" : "not-sent";
};

export const afterInvitesSent = (input: {
  readonly household: Household;
  readonly existing: MeetingSchedule | undefined;
  readonly recurrence: MeetingRecurrence;
  readonly plan: InvitePlan;
  readonly outcome: InviteOutcome;
}): {
  readonly schedule: MeetingSchedule;
  readonly delivery: InviteDelivery;
  readonly sentTo: readonly MemberId[];
} => {
  const { household, existing, recurrence, plan, outcome } = input;
  const delivery = deliveryOf(plan, outcome);
  return {
    schedule: {
      householdId: household.id,
      recurrence,
      invite: {
        sequence: plan.sequence,
        holders: holdersAfter(existing?.invite.holders ?? [], plan, outcome),
        upToDate: delivery === "sent" || delivery === "unchanged",
        timeZone: delivery === "sent" || !existing ? household.timeZone : existing.invite.timeZone,
      },
    },
    delivery,
    sentTo: membersSent(household, delivery),
  };
};

export const cancellationOnDeletion = (
  schedule: MeetingSchedule,
  household: Household,
  now: Date,
): { readonly cancel: CalendarInvite; readonly sender: Identity } | undefined => {
  const [sender] = linkedIdentities(household);
  if (!sender || schedule.invite.holders.length === 0) return undefined;
  return {
    sender,
    cancel: inviteOf({
      method: "cancel",
      household,
      recurrence: schedule.recurrence,
      timeZone: schedule.invite.timeZone,
      sequence: schedule.invite.sequence + 1,
      to: schedule.invite.holders,
      now,
    }),
  };
};

export const cancellationAfterHouseholdGone = (
  { request, sequence }: InvitePlan,
  outcome: InviteOutcome,
  now: Date,
): CalendarInvite | undefined =>
  request && outcome.kind === "sent" && outcome.request?.ok
    ? { ...request, method: "cancel", sequence: sequence + 1, sentAt: now }
    : undefined;

// A holder can be someone who has left; their address stays only so the next change takes the Meetings off their calendar.
const holdersStillInHousehold = (holders: MeetingSchedule["invite"]["holders"], household: Household) =>
  holders.filter((holder) => includes(recipientsOf(household), holder));

export const toScheduleExport = (
  { recurrence: { rule, changes }, invite }: MeetingSchedule,
  household: Household,
): JsonValue => ({
  cadence: rule.cadence,
  time: rule.time,
  firstOn: rule.firstOn,
  ...(rule.lastStartedOn ? { lastStartedOn: rule.lastStartedOn } : {}),
  changes: changes.map((change) => ({ ...change })),
  invite: {
    sequence: invite.sequence,
    sentTo: holdersStillInHousehold(invite.holders, household).map(({ address, name }) => ({ address, name })),
    upToDate: invite.upToDate,
    timeZone: invite.timeZone,
  },
});
