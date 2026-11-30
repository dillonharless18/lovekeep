import type { MemberId } from "@kin/shared";
import { z } from "zod";
import type { Clock } from "../clock/ports";
import type { RegisteredDevice } from "../devices/core";
import type { DeviceTokensRepository } from "../devices/ports";
import {
  afterPush,
  batchesOf,
  PUSH_RECEIPTS_KEPT_FOR_MS,
  PUSH_RECEIPTS_READY_AFTER_MS,
  receiptsAnswered,
  receiptsToCheck,
  type DeviceAnswer,
  type PushDelivery,
  type PushNotification,
  type ReceiptAnswer,
} from "./core";
import type { PushNotifier } from "./ports";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const SEND_TIMEOUT_MS = 15_000;
const DEVICE_LOOKUP_TIMEOUT_MS = 5_000;
// Expo's push service takes at most 100 messages per send request and 1,000
// ids per receipts request, and answers DeviceNotRegistered for a token it will
// no longer deliver to:
// https://docs.expo.dev/push-notifications/sending-notifications/
const MESSAGES_PER_REQUEST = 100;
const RECEIPTS_PER_REQUEST = 1_000;
const DEVICE_NOT_REGISTERED = "DeviceNotRegistered";

export type ExpoPushNotifierConfig = {
  readonly deviceTokens: Pick<
    DeviceTokensRepository,
    "devicesOf" | "forget" | "awaitReceipts" | "awaitingReceipts" | "settleReceipts"
  >;
  readonly clock: Clock;
  readonly accessToken?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  readonly lookupTimeoutMs?: number;
};

const ExpoError = z.object({ status: z.literal("error"), details: z.object({ error: z.string().regex(/^[A-Za-z]{1,64}$/).optional().catch(undefined) }).optional() });
type ExpoError = z.infer<typeof ExpoError>;

const PushTickets = z.object({
  data: z.array(z.union([z.object({ status: z.literal("ok"), id: z.string().min(1) }), ExpoError])),
});
type PushTicket = z.infer<typeof PushTickets>["data"][number];

const PushReceipts = z.object({
  data: z.record(z.string(), z.union([z.object({ status: z.literal("ok") }), ExpoError])),
});
type PushReceipt = z.infer<typeof PushReceipts>["data"][string];

const isDeviceNotRegistered = (answer: ExpoError) => answer.details?.error === DEVICE_NOT_REGISTERED;

const answerTo = ({ token, registeredAt }: RegisteredDevice, ticket: PushTicket): DeviceAnswer => {
  if (ticket.status === "ok") return { token, registeredAt, answer: "accepted", receiptId: ticket.id };
  return { token, registeredAt, answer: isDeviceNotRegistered(ticket) ? "device-gone" : "refused" };
};

const receiptAnswerTo = (receipt: PushReceipt): ReceiptAnswer => {
  if (receipt.status === "ok") return "delivered";
  return isDeviceNotRegistered(receipt) ? "device-gone" : "failed";
};

const receiptErrorsOf = (receipts: readonly PushReceipt[]) => [
  ...new Set(receipts.flatMap((receipt) => (receipt.status === "error" && !isDeviceNotRegistered(receipt) ? [receipt.details?.error ?? "failed"] : []))),
];

const jsonIn = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

class NotSent extends Error {}
class Stopped extends Error {}

const notSent = (code: string): PushDelivery => {
  console.error(`Push not sent: ${code}`);
  return "not-sent";
};

const within = <T>(timeoutMs: number, work: () => Promise<T>): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
  });
  return Promise.race([Promise.resolve().then(work), expired]).finally(() => clearTimeout(timer));
};

export const makeExpoPushNotifier = (config: ExpoPushNotifierConfig): PushNotifier => {
  const { deviceTokens, clock } = config;
  const fetchFrom = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? SEND_TIMEOUT_MS;
  const lookupTimeoutMs = config.lookupTimeoutMs ?? DEVICE_LOOKUP_TIMEOUT_MS;
  const headers = {
    accept: "application/json",
    "content-type": "application/json",
    ...(config.accessToken ? { authorization: `Bearer ${config.accessToken}` } : {}),
  };
  const inDeviceStore = <T>(work: () => Promise<T>) =>
    within(lookupTimeoutMs, work).catch(() => {
      throw new NotSent("devices-unavailable");
    });

  const askExpo = async <T>(url: string, body: unknown, answer: z.ZodType<T>, stopping?: AbortSignal): Promise<T> => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = stopping ? AbortSignal.any([timeout, stopping]) : timeout;
    const asFailure = (error: unknown): never => {
      if (stopping?.aborted) throw new Stopped();
      if (error instanceof Error && error.name === "TimeoutError") throw new NotSent("timeout");
      throw new NotSent("unreachable");
    };
    const response = await fetchFrom(url, { method: "POST", headers, body: JSON.stringify(body), redirect: "error", signal }).catch(
      asFailure,
    );
    if (!response.ok) throw new NotSent(String(response.status));
    const text = await response.text().catch(asFailure);
    const parsed = answer.safeParse(jsonIn(text));
    if (!parsed.success) throw new NotSent("unreadable-response");
    return parsed.data;
  };

  const guarded = async (failure: string, work: () => Promise<void>) => {
    try {
      await inDeviceStore(work);
    } catch (error) {
      if (!(error instanceof NotSent)) throw error;
      console.error(`${failure}: ${error.message}`);
    }
  };

  const ticketsFor = async (devices: readonly RegisteredDevice[], notification: PushNotification) => {
    const messages = devices.map(({ token: to }) => ({ to, title: notification.title, body: notification.body, sound: "default" }));
    const { data } = await askExpo(EXPO_PUSH_URL, messages, PushTickets);
    if (data.length !== devices.length) throw new NotSent("unreadable-response");
    return data;
  };

  const deliver = async (
    push: { readonly memberId: MemberId; readonly sentAt: Date },
    devices: readonly RegisteredDevice[],
    notification: PushNotification,
  ): Promise<PushDelivery> => {
    const tickets = (
      await Promise.all(batchesOf(devices, MESSAGES_PER_REQUEST).map((chunk) => ticketsFor(chunk, notification)))
    ).flat();
    const answers = tickets.flatMap((ticket, i) => {
      const device = devices[i];
      return device ? [answerTo(device, ticket)] : [];
    });
    const followUp = afterPush(push, answers);
    await Promise.all([
      guarded("Devices not forgotten", () => deviceTokens.forget(followUp.forget)),
      guarded("Push receipts not awaited", () => deviceTokens.awaitReceipts(followUp.awaitReceipts)),
    ]);
    if (answers.some(({ answer }) => answer === "accepted")) return "sent";
    const [refusal] = tickets.flatMap((ticket) => (ticket.status === "error" ? [ticket.details?.error] : []));
    return notSent(refusal ?? "refused");
  };

  const checkReceipts = async (stopping?: AbortSignal) => {
    const step = <T>(work: () => Promise<T>) => {
      if (stopping?.aborted) throw new Stopped();
      return inDeviceStore(work);
    };
    const now = clock.now();
    const awaited = await step(() =>
      deviceTokens.awaitingReceipts(new Date(now.getTime() - PUSH_RECEIPTS_READY_AFTER_MS), RECEIPTS_PER_REQUEST),
    );
    const { expired, ask } = receiptsToCheck(awaited, new Date(now.getTime() - PUSH_RECEIPTS_KEPT_FOR_MS));
    if (expired.length > 0) await step(() => deviceTokens.settleReceipts(expired));
    if (ask.length === 0) return;
    if (stopping?.aborted) throw new Stopped();
    const { data } = await askExpo(EXPO_RECEIPTS_URL, { ids: ask.map(({ receiptId }) => receiptId) }, PushReceipts, stopping);
    const errors = receiptErrorsOf(ask.flatMap(({ receiptId }) => data[receiptId] ?? []));
    if (errors.length > 0) console.error(`Push receipt errors: ${errors.join(", ")}`);
    const answers = new Map(Object.entries(data).map(([id, receipt]) => [id, receiptAnswerTo(receipt)]));
    const { forget, settle } = receiptsAnswered(ask, answers);
    await step(() => deviceTokens.forget(forget));
    await step(() => deviceTokens.settleReceipts(settle));
  };

  return {
    send: async (memberId, notification) => {
      const sentAt = clock.now();
      try {
        const devices = await inDeviceStore(() => deviceTokens.devicesOf(memberId));
        if (devices.length === 0) return "no-devices";
        return await deliver({ memberId, sentAt }, devices, notification);
      } catch (error) {
        if (error instanceof NotSent) return notSent(error.message);
        throw error;
      }
    },

    checkDeliveries: async (stopping) => {
      try {
        await checkReceipts(stopping);
      } catch (error) {
        if (error instanceof Stopped) return;
        if (!(error instanceof NotSent)) throw error;
        console.error(`Push receipts not checked: ${error.message}`);
      }
    },
  };
};
