import {
  DAY_MS,
  nextMeeting,
  type HouseholdId,
  type InviteDelivery,
  type JsonValue,
  type Language,
  type MeetingRecurrence,
  type Result,
  type TimeZone,
  type UpcomingMeeting,
} from "@kin/shared";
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

type CalendarInviteDetails = {
  readonly uid: string;
  readonly sequence: number;
  readonly to: readonly InviteRecipient[];
  readonly language: Language;
  readonly sentAt: Date;
};

export type CalendarInviteRequest = CalendarInviteDetails & {
  readonly method: "request";
  readonly recurrence: MeetingRecurrence;
  readonly timeZone: TimeZone;
  readonly next?: UpcomingMeeting;
};

export type CalendarInviteCancellation = CalendarInviteDetails & {
  readonly method: "cancel";
  readonly scope: "removed-recipients" | "series";
};

export type CalendarInvite = CalendarInviteRequest | CalendarInviteCancellation;

export type InvitePlan = {
  readonly unchanged?: true;
  readonly sequence: number;
  readonly request?: CalendarInviteRequest;
  readonly cancel?: CalendarInviteCancellation;
};

export type InviteOutcome =
  | { readonly kind: "over-budget" }
  | {
      readonly kind: "sent";
      readonly request?: Result<void, "not-sent">;
      readonly cancel?: Result<void, "not-sent">;
    };

export const inviteUidFor = (householdId: HouseholdId) => `meeting-schedule-${householdId}@kin`;

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const includes = (recipients: readonly InviteRecipient[], { address }: InviteRecipient) =>
  recipients.some((recipient) => sameAddress(recipient.address, address));

export const recipientsOf = (household: Household): readonly InviteRecipient[] =>
  household.members.flatMap(({ name, email }) => (email ? [{ address: email, name }] : []));

const requestFor = (
  details: CalendarInviteDetails,
  recurrence: MeetingRecurrence,
  timeZone: TimeZone,
): CalendarInviteRequest => {
  const next = nextMeeting(recurrence, timeZone, details.sentAt);
  return {
    ...details,
    method: "request",
    recurrence,
    timeZone,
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

export const invitesFor = (input: {
  readonly household: Household;
  readonly existing: MeetingSchedule | undefined;
  readonly recurrence: MeetingRecurrence;
  readonly now: Date;
}): InvitePlan => {
  const { household, existing, recurrence, now } = input;
  const recipients = recipientsOf(household);
  if (
    existing?.invite.upToDate &&
    existing.invite.timeZone === household.timeZone &&
    isDeepStrictEqual(existing.recurrence, recurrence) &&
    holdsTheSame(existing.invite.holders, recipients)
  ) {
    return { unchanged: true, sequence: existing.invite.sequence };
  }
  const dropped = (existing?.invite.holders ?? []).filter((holder) => !includes(recipients, holder));
  const sequence = existing ? existing.invite.sequence + 1 : 0;
  const details = { uid: inviteUidFor(household.id), sequence, language: household.language, sentAt: now };
  return {
    sequence,
    ...(recipients.length > 0
      ? { request: requestFor({ ...details, to: recipients }, recurrence, household.timeZone) }
      : {}),
    ...(dropped.length > 0
      ? { cancel: { ...details, method: "cancel", scope: "removed-recipients", to: dropped } }
      : {}),
  };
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
}): { readonly schedule: MeetingSchedule; readonly delivery: InviteDelivery } => {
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
  };
};

export const cancellationOnDeletion = (
  schedule: MeetingSchedule,
  household: Household,
  now: Date,
): { readonly cancel: CalendarInviteCancellation; readonly sender: Identity } | undefined => {
  const [sender] = linkedIdentities(household);
  if (!sender || schedule.invite.holders.length === 0) return undefined;
  return {
    sender,
    cancel: {
      method: "cancel",
      scope: "series",
      uid: inviteUidFor(schedule.householdId),
      sequence: schedule.invite.sequence + 1,
      to: schedule.invite.holders,
      language: household.language,
      sentAt: now,
    },
  };
};

export const cancellationAfterHouseholdGone = (
  { request, sequence }: InvitePlan,
  outcome: InviteOutcome,
  now: Date,
): CalendarInviteCancellation | undefined =>
  request && outcome.kind === "sent" && outcome.request?.ok
    ? {
        method: "cancel",
        scope: "series",
        uid: request.uid,
        sequence: sequence + 1,
        to: request.to,
        language: request.language,
        sentAt: now,
      }
    : undefined;

export const toScheduleExport = ({ recurrence: { rule, changes }, invite }: MeetingSchedule): JsonValue => ({
  cadence: rule.cadence,
  time: rule.time,
  firstOn: rule.firstOn,
  ...(rule.lastStartedOn ? { lastStartedOn: rule.lastStartedOn } : {}),
  changes: changes.map((change) => ({ ...change })),
  invite: {
    sequence: invite.sequence,
    sentTo: invite.holders.map(({ address, name }) => ({ address, name })),
    upToDate: invite.upToDate,
    timeZone: invite.timeZone,
  },
});
