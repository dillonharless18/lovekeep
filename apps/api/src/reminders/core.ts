import {
  err,
  MINUTE_MS,
  ok,
  type DeviceToken,
  type HouseholdId,
  type JsonValue,
  type MemberId,
  type ReminderId,
  type Result,
} from "@kin/shared";
import type { PushedDevice } from "../devices/core";
import { isLinkedTo, type Household } from "../households/core";
import type { Identity } from "../sessions/core";

export type PushNotification = {
  readonly title: string;
  readonly body: string;
};

export type ReminderRecipients =
  | { readonly kind: "household" }
  | { readonly kind: "member"; readonly memberId: MemberId };

export type ReminderRequest = {
  readonly key: string;
  readonly for: ReminderRecipients;
  readonly dueAt: Date;
  readonly notification: PushNotification;
};

export type Reminder = {
  readonly id: ReminderId;
  readonly householdId: HouseholdId;
  readonly key: string;
  readonly memberIds: readonly MemberId[];
  readonly dueAt: Date;
  readonly notification: PushNotification;
};

export type ReminderDispatch = {
  readonly send: readonly Reminder[];
  readonly expire: readonly Reminder[];
};

export type PushDeliveryRequest = {
  readonly memberId: MemberId;
  readonly notification: PushNotification;
};

export type PushDelivery = "sent" | "no-devices" | "not-sent";

export type DispatchReport = {
  readonly expired: number;
  readonly deliveries: Readonly<Record<PushDelivery, number>>;
};

export const REMINDER_LATENESS_LIMIT_MS = 6 * 60 * MINUTE_MS;

const recipientsOf = (household: Household, recipients: ReminderRecipients): readonly MemberId[] =>
  recipients.kind === "household"
    ? household.members.map((member) => member.id)
    : household.members.filter((member) => member.id === recipients.memberId).map((member) => member.id);

export const reminderFor = (input: {
  readonly household: Household;
  readonly id: ReminderId;
  readonly request: ReminderRequest;
}): Result<Reminder, "member-not-in-household"> => {
  const { household, id, request } = input;
  const memberIds = recipientsOf(household, request.for);
  if (memberIds.length === 0) return err("member-not-in-household");
  return ok({
    id,
    householdId: household.id,
    key: request.key,
    memberIds,
    dueAt: request.dueAt,
    notification: request.notification,
  });
};

export const remindersDue = (reminders: readonly Reminder[], now: Date): ReminderDispatch => {
  const due = reminders.filter((reminder) => reminder.dueAt.getTime() <= now.getTime());
  const isTooLate = (reminder: Reminder) =>
    now.getTime() - reminder.dueAt.getTime() > REMINDER_LATENESS_LIMIT_MS;
  return {
    send: due.filter((reminder) => !isTooLate(reminder)),
    expire: due.filter(isTooLate),
  };
};

export const deliveriesFor = (reminders: readonly Reminder[]): readonly PushDeliveryRequest[] =>
  reminders.flatMap((reminder) =>
    reminder.memberIds.map((memberId) => ({ memberId, notification: reminder.notification })),
  );

export const batchesOf = <T>(items: readonly T[], size: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

export const soonestFirst = (reminders: readonly Reminder[]): readonly Reminder[] =>
  reminders.toSorted((a, b) => a.dueAt.getTime() - b.dueAt.getTime());

export const remindersIncluding = (
  reminders: readonly Reminder[],
  household: Household,
  viewer: Identity,
): readonly Reminder[] => {
  const member = household.members.find((each) => isLinkedTo(each, viewer));
  return reminders.filter((reminder) => member !== undefined && reminder.memberIds.includes(member.id));
};

export const toRemindersExport = (reminders: readonly Reminder[]): JsonValue =>
  soonestFirst(reminders).map((reminder) => ({
    key: reminder.key,
    memberIds: [...reminder.memberIds],
    dueAt: reminder.dueAt.toISOString(),
    title: reminder.notification.title,
    body: reminder.notification.body,
  }));

export const dispatchReportOf = (
  expired: readonly Reminder[],
  deliveries: readonly PushDelivery[],
): DispatchReport => ({
  expired: expired.length,
  deliveries: {
    sent: deliveries.filter((delivery) => delivery === "sent").length,
    "no-devices": deliveries.filter((delivery) => delivery === "no-devices").length,
    "not-sent": deliveries.filter((delivery) => delivery === "not-sent").length,
  },
});

export const didAnything = ({ expired, deliveries }: DispatchReport) =>
  expired + deliveries.sent + deliveries["no-devices"] + deliveries["not-sent"] > 0;

export const countsOf = ({ expired, deliveries }: DispatchReport) =>
  `expired ${expired}, sent ${deliveries.sent}, no-devices ${deliveries["no-devices"]}, not-sent ${deliveries["not-sent"]}`;

export type DeviceAnswer = {
  readonly token: DeviceToken;
  readonly answer: "accepted" | "device-gone" | "refused";
};

export const devicesGone = (
  push: { readonly memberId: MemberId; readonly sentAt: Date },
  answers: readonly DeviceAnswer[],
): readonly PushedDevice[] =>
  answers
    .filter(({ answer }) => answer === "device-gone")
    .map(({ token }) => ({ token, memberId: push.memberId, sentAt: push.sentAt }));
