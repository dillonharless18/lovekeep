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
  type PushOpens,
} from "@kin/shared";
import { registrationOf, type AwaitedReceipt, type PushedDevice, type RegisteredDevice } from "../devices/core";
import { memberIdOf, type Household } from "../households/core";
import type { Identity } from "../sessions/core";

export type PushNotification = {
  readonly title: string;
  readonly body: string;
  readonly opens?: PushOpens;
};

export type ReminderRecipients =
  | { readonly kind: "household" }
  | { readonly kind: "member"; readonly memberId: MemberId };

export type ReminderRequest = {
  readonly key: string;
  readonly for: ReminderRecipients;
  readonly dueAt: Date;
  readonly notification: PushNotification;
  readonly sendsOnceUntil?: Date;
};

export type HouseholdReminderRequest = Omit<ReminderRequest, "for">;

export type Reminder = {
  readonly id: ReminderId;
  readonly householdId: HouseholdId;
  readonly key: string;
  readonly memberIds: readonly MemberId[];
  readonly dueAt: Date;
  readonly notification: PushNotification;
  readonly sendsOnceUntil?: Date;
};

export type Unreadable = "unreadable";

export type StoredReminder = Omit<Reminder, "memberIds" | "notification"> & {
  readonly memberIds: readonly MemberId[] | Unreadable;
  readonly notification: Omit<PushNotification, "opens"> & { readonly opens?: PushOpens | Unreadable };
};

export type RemindersRead = {
  readonly readable: readonly Reminder[];
  readonly givenUp: readonly ReminderId[];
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
  readonly givenUp: readonly ReminderId[];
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
    ...(request.sendsOnceUntil ? { sendsOnceUntil: request.sendsOnceUntil } : {}),
  });
};

export const householdReminderFor = (input: {
  readonly household: Household;
  readonly id: ReminderId;
  readonly request: HouseholdReminderRequest;
}): Reminder => ({
  id: input.id,
  householdId: input.household.id,
  key: input.request.key,
  memberIds: input.household.members.map((member) => member.id),
  dueAt: input.request.dueAt,
  notification: input.request.notification,
  ...(input.request.sendsOnceUntil ? { sendsOnceUntil: input.request.sendsOnceUntil } : {}),
});

const readableOf = (stored: StoredReminder): readonly Reminder[] => {
  const { memberIds, notification } = stored;
  if (memberIds === "unreadable") return [];
  const { opens, ...withoutLink } = notification;
  const link = opens === undefined || opens === "unreadable" ? {} : { opens };
  return [{ ...stored, memberIds, notification: { ...withoutLink, ...link } }];
};

export const whollyReadable = (stored: StoredReminder): Reminder | undefined => {
  const [reminder] = readableOf(stored);
  return stored.notification.opens === "unreadable" ? undefined : reminder;
};

export const remindersReadFrom = (stored: readonly StoredReminder[]): RemindersRead => ({
  readable: stored.flatMap(readableOf),
  givenUp: stored.filter(({ memberIds }) => memberIds === "unreadable").map(({ id }) => id),
});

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

export const soonestFirst = <R extends Pick<Reminder, "dueAt">>(reminders: readonly R[]): readonly R[] =>
  reminders.toSorted((a, b) => a.dueAt.getTime() - b.dueAt.getTime());

export const remindersIncluding = (
  reminders: readonly Reminder[],
  household: Household,
  viewer: Identity,
): readonly Reminder[] => {
  const memberId = memberIdOf(household, viewer);
  return reminders.filter((reminder) => memberId !== undefined && reminder.memberIds.includes(memberId));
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
  expired: readonly StoredReminder[],
  deliveries: readonly PushDelivery[],
  givenUp: readonly ReminderId[],
): DispatchReport => ({
  expired: expired.length,
  deliveries: {
    sent: deliveries.filter((delivery) => delivery === "sent").length,
    "no-devices": deliveries.filter((delivery) => delivery === "no-devices").length,
    "not-sent": deliveries.filter((delivery) => delivery === "not-sent").length,
  },
  givenUp,
});

export const didAnything = ({ expired, deliveries, givenUp }: DispatchReport) =>
  expired + deliveries.sent + deliveries["no-devices"] + deliveries["not-sent"] + givenUp.length > 0;

export const countsOf = ({ expired, deliveries, givenUp }: DispatchReport) =>
  `expired ${expired}, sent ${deliveries.sent}, no-devices ${deliveries["no-devices"]}, not-sent ${deliveries["not-sent"]}, given up ${givenUp.length}`;

export const PUSH_RECEIPTS_READY_AFTER_MS = 15 * MINUTE_MS;
export const PUSH_RECEIPTS_KEPT_FOR_MS = 24 * 60 * MINUTE_MS;

type AnsweringDevice = Pick<RegisteredDevice, "token" | "registeredAt">;

export type DeviceAnswer =
  | (AnsweringDevice & { readonly answer: "accepted"; readonly receiptId: string })
  | (AnsweringDevice & { readonly answer: "device-gone" | "refused" });

export type ReceiptAnswer = "delivered" | "device-gone" | "failed";

type Push = { readonly memberId: MemberId; readonly sentAt: Date };

const pushedTo = (push: Push, { token, registeredAt }: AnsweringDevice): PushedDevice => ({
  token,
  memberId: push.memberId,
  registeredAt,
});

export const afterPush = (
  push: Push,
  answers: readonly DeviceAnswer[],
): { readonly forget: readonly PushedDevice[]; readonly awaitReceipts: readonly AwaitedReceipt[] } => ({
  forget: answers
    .filter(({ answer }) => answer === "device-gone")
    .map((gone) => pushedTo(push, gone)),
  awaitReceipts: answers.flatMap((each) =>
    each.answer === "accepted" ? [{ ...pushedTo(push, each), receiptId: each.receiptId, sentAt: push.sentAt }] : [],
  ),
});

export const receiptsToCheck = (
  awaited: readonly AwaitedReceipt[],
  discardedBy: Date,
): { readonly expired: readonly string[]; readonly ask: readonly AwaitedReceipt[] } => ({
  expired: awaited.filter(({ sentAt }) => sentAt.getTime() < discardedBy.getTime()).map(({ receiptId }) => receiptId),
  ask: awaited.filter(({ sentAt }) => sentAt.getTime() >= discardedBy.getTime()),
});

export const receiptsAnswered = (
  asked: readonly AwaitedReceipt[],
  answers: ReadonlyMap<string, ReceiptAnswer>,
): { readonly forget: readonly PushedDevice[]; readonly settle: readonly string[] } => ({
  forget: asked
    .filter(({ receiptId }) => answers.get(receiptId) === "device-gone")
    .map(registrationOf),
  settle: asked.filter(({ receiptId }) => answers.has(receiptId)).map(({ receiptId }) => receiptId),
});
