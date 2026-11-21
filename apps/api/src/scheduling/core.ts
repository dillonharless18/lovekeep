import {
  DAY_MS,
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

export const INVITE_RECIPIENTS_PER_DAY = 20;

export type InviteRecipient = {
  readonly address: string;
  readonly name: string;
};

export type InviteSend = {
  readonly at: Date;
  readonly recipients: number;
};

export type MeetingSchedule = {
  readonly householdId: HouseholdId;
  readonly recurrence: MeetingRecurrence;
  readonly invite: {
    readonly sequence: number;
    readonly holders: readonly InviteRecipient[];
    readonly recentSends: readonly InviteSend[];
  };
};

export type CalendarInvite = {
  readonly method: "request" | "cancel";
  readonly uid: string;
  readonly sequence: number;
  readonly recurrence: MeetingRecurrence;
  readonly to: readonly InviteRecipient[];
  readonly language: Language;
  readonly sentAt: Date;
  readonly next?: UpcomingMeeting;
};

export type ScheduleInvites = {
  readonly request?: CalendarInvite;
  readonly cancel?: CalendarInvite;
};

export type InvitePlan = { readonly kind: "send"; readonly invites: ScheduleInvites } | { readonly kind: "over-budget" };

export type SendResults = {
  readonly request?: Result<void, "not-sent">;
  readonly cancel?: Result<void, "not-sent">;
};

export const inviteUidFor = (householdId: HouseholdId) => `meeting-schedule-${householdId}@kin`;

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const includes = (recipients: readonly InviteRecipient[], { address }: InviteRecipient) =>
  recipients.some((recipient) => sameAddress(recipient.address, address));

export const recipientsOf = (household: Household): readonly InviteRecipient[] =>
  household.members.flatMap(({ name, email }) => (email ? [{ address: email, name }] : []));

const nextSequence = (existing: MeetingSchedule | undefined) => (existing ? existing.invite.sequence + 1 : 0);

const sendsInTheLastDay = (sends: readonly InviteSend[], now: Date) =>
  sends.filter(({ at }) => now.getTime() - at.getTime() < DAY_MS);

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

const recipientCount = ({ request, cancel }: ScheduleInvites) =>
  (request?.to.length ?? 0) + (cancel?.to.length ?? 0);

export const invitesFor = (input: {
  readonly household: Household;
  readonly existing: MeetingSchedule | undefined;
  readonly recurrence: MeetingRecurrence;
  readonly now: Date;
}): InvitePlan => {
  const { household, existing, recurrence, now } = input;
  const recipients = recipientsOf(household);
  const dropped = (existing?.invite.holders ?? []).filter((holder) => !includes(recipients, holder));
  const sequence = nextSequence(existing);
  const inviteTo = (method: CalendarInvite["method"], to: readonly InviteRecipient[]) =>
    to.length > 0 ? inviteOf({ method, household, recurrence, sequence, to, now }) : undefined;
  const request = inviteTo("request", recipients);
  const cancel = inviteTo("cancel", dropped);
  const invites: ScheduleInvites = { ...(request ? { request } : {}), ...(cancel ? { cancel } : {}) };

  const usedToday = sendsInTheLastDay(existing?.invite.recentSends ?? [], now).reduce(
    (total, { recipients: count }) => total + count,
    0,
  );
  return usedToday + recipientCount(invites) > INVITE_RECIPIENTS_PER_DAY
    ? { kind: "over-budget" }
    : { kind: "send", invites };
};

const holdersAfter = (
  before: readonly InviteRecipient[],
  invites: ScheduleInvites,
  sent: SendResults,
): readonly InviteRecipient[] => {
  const withRequest =
    invites.request && sent.request?.ok
      ? [...invites.request.to, ...before.filter((holder) => !includes(invites.request?.to ?? [], holder))]
      : before;
  return invites.cancel && sent.cancel?.ok
    ? withRequest.filter((holder) => !includes(invites.cancel?.to ?? [], holder))
    : withRequest;
};

const deliveryOf = (plan: InvitePlan, sent: SendResults): InviteDelivery => {
  if (plan.kind === "over-budget") return "over-budget";
  if (!plan.invites.request) return "no-recipients";
  return sent.request?.ok ? "sent" : "not-sent";
};

export const afterInvitesSent = (input: {
  readonly household: Household;
  readonly existing: MeetingSchedule | undefined;
  readonly recurrence: MeetingRecurrence;
  readonly plan: InvitePlan;
  readonly sent: SendResults;
  readonly now: Date;
}): { readonly schedule: MeetingSchedule; readonly delivery: InviteDelivery } => {
  const { household, existing, recurrence, plan, sent, now } = input;
  const before = existing?.invite.holders ?? [];
  const recentSends = sendsInTheLastDay(existing?.invite.recentSends ?? [], now);
  const attempted = plan.kind === "send" ? recipientCount(plan.invites) : 0;

  return {
    schedule: {
      householdId: household.id,
      recurrence,
      invite: {
        sequence: nextSequence(existing),
        holders: plan.kind === "send" ? holdersAfter(before, plan.invites, sent) : before,
        recentSends: attempted > 0 ? [...recentSends, { at: now, recipients: attempted }] : recentSends,
      },
    },
    delivery: deliveryOf(plan, sent),
  };
};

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

export const toScheduleExport = (schedule: MeetingSchedule): JsonValue => ({
  cadence: schedule.recurrence.rule.cadence,
  time: schedule.recurrence.rule.time,
  timeZone: schedule.recurrence.rule.timeZone,
  firstOn: schedule.recurrence.rule.firstOn,
  changes: schedule.recurrence.changes.map((change) => ({ ...change })),
  invite: {
    sequence: schedule.invite.sequence,
    sentTo: schedule.invite.holders.map(({ address, name }) => ({ address, name })),
    recentSends: schedule.invite.recentSends.map(({ at, recipients }) => ({ at: at.toISOString(), recipients })),
  },
});
