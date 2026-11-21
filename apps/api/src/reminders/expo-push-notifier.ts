import { MINUTE_MS, type DeviceToken } from "@kin/shared";
import { z } from "zod";
import type { Clock } from "../clock/ports";
import type { AwaitedReceipt } from "../devices/core";
import type { DeviceTokensRepository } from "../devices/ports";
import { batchesOf, type PushDelivery, type PushNotification } from "./core";
import type { PushNotifier } from "./ports";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const SEND_TIMEOUT_MS = 15_000;
const DEVICE_LOOKUP_TIMEOUT_MS = 5_000;
// Expo's push service takes at most 100 messages per send request and 1,000
// ids per receipts request. Receipts are ready about 15 minutes after sending
// and kept for 24 hours:
// https://docs.expo.dev/push-notifications/sending-notifications/
const MESSAGES_PER_REQUEST = 100;
const RECEIPTS_PER_REQUEST = 1_000;
const RECEIPTS_READY_AFTER_MS = 15 * MINUTE_MS;
const RECEIPTS_KEPT_FOR_MS = 24 * 60 * MINUTE_MS;
const DEVICE_NOT_REGISTERED = "DeviceNotRegistered";

export type ExpoPushNotifierConfig = {
  readonly deviceTokens: Pick<
    DeviceTokensRepository,
    "tokensOf" | "forget" | "awaitReceipts" | "awaitingReceipts" | "settleReceipts"
  >;
  readonly clock: Clock;
  readonly accessToken?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  readonly lookupTimeoutMs?: number;
};

const ExpoError = z.object({ status: z.literal("error"), details: z.object({ error: z.string().optional() }).optional() });
type ExpoError = z.infer<typeof ExpoError>;

const PushTickets = z.object({
  data: z.array(z.union([z.object({ status: z.literal("ok"), id: z.string().min(1) }), ExpoError])),
});
type PushTicket = z.infer<typeof PushTickets>["data"][number];

const PushReceipts = z.object({
  data: z.record(z.string(), z.union([z.object({ status: z.literal("ok") }), ExpoError])),
});
type PushReceipts = z.infer<typeof PushReceipts>["data"];

class NotSent extends Error {}

const notSent = (code: string): PushDelivery => {
  console.error(`Push not sent: ${code}`);
  return "not-sent";
};

const isDeviceNotRegistered = (answer: { readonly status: string } | ExpoError | undefined) =>
  answer?.status === "error" && "details" in answer && answer.details?.error === DEVICE_NOT_REGISTERED;

const within = <T>(timeoutMs: number, work: () => Promise<T>): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
  });
  return Promise.race([Promise.resolve().then(work), expired]).finally(() => clearTimeout(timer));
};

const settledBy = (awaited: readonly AwaitedReceipt[], receipts: PushReceipts, now: Date) => ({
  gone: awaited.filter(({ ticketId }) => isDeviceNotRegistered(receipts[ticketId])).map(({ token }) => token),
  settled: awaited
    .filter(({ ticketId, sentAt }) => ticketId in receipts || now.getTime() - sentAt.getTime() > RECEIPTS_KEPT_FOR_MS)
    .map(({ ticketId }) => ticketId),
});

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

  const askExpo = async <T>(url: string, body: unknown, answer: z.ZodType<T>): Promise<T> => {
    const response = await fetchFrom(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((error: unknown) => {
      throw new NotSent(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "unreachable");
    });
    if (!response.ok) throw new NotSent(String(response.status));
    const parsed = answer.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) throw new NotSent("unreadable-response");
    return parsed.data;
  };

  const ticketsFor = async (devices: readonly DeviceToken[], notification: PushNotification) => {
    const messages = devices.map((to) => ({ to, title: notification.title, body: notification.body, sound: "default" }));
    const { data } = await askExpo(EXPO_PUSH_URL, messages, PushTickets);
    if (data.length !== devices.length) throw new NotSent("unreadable-response");
    return devices.flatMap((token, i) => {
      const ticket = data[i];
      return ticket ? [{ ticket, token }] : [];
    });
  };

  const followUp = async (tickets: readonly { readonly ticket: PushTicket; readonly token: DeviceToken }[]) => {
    const sentAt = clock.now();
    const gone = tickets.filter(({ ticket }) => isDeviceNotRegistered(ticket)).map(({ token }) => token);
    const awaited = tickets.flatMap(({ ticket, token }) =>
      ticket.status === "ok" ? [{ ticketId: ticket.id, token, sentAt }] : [],
    );
    try {
      await inDeviceStore(() => deviceTokens.forget(gone));
      await inDeviceStore(() => deviceTokens.awaitReceipts(awaited));
    } catch (error) {
      if (!(error instanceof NotSent)) throw error;
      console.error(`Push receipts not awaited: ${error.message}`);
    }
  };

  const deliver = async (devices: readonly DeviceToken[], notification: PushNotification): Promise<PushDelivery> => {
    const tickets = (
      await Promise.all(batchesOf(devices, MESSAGES_PER_REQUEST).map((chunk) => ticketsFor(chunk, notification)))
    ).flat();
    await followUp(tickets);
    if (tickets.some(({ ticket }) => ticket.status === "ok")) return "sent";
    const [refusal] = tickets.flatMap(({ ticket }) => (ticket.status === "error" ? [ticket.details?.error] : []));
    return notSent(refusal ?? "refused");
  };

  const checkReceipts = async () => {
    const now = clock.now();
    const awaited = await inDeviceStore(() =>
      deviceTokens.awaitingReceipts(new Date(now.getTime() - RECEIPTS_READY_AFTER_MS), RECEIPTS_PER_REQUEST),
    );
    if (awaited.length === 0) return;
    const { data } = await askExpo(EXPO_RECEIPTS_URL, { ids: awaited.map(({ ticketId }) => ticketId) }, PushReceipts);
    const { gone, settled } = settledBy(awaited, data, now);
    await inDeviceStore(() => deviceTokens.forget(gone));
    await inDeviceStore(() => deviceTokens.settleReceipts(settled));
  };

  return {
    send: async (memberId, notification) => {
      try {
        const devices = await inDeviceStore(() => deviceTokens.tokensOf(memberId));
        if (devices.length === 0) return "no-devices";
        return await deliver(devices, notification);
      } catch (error) {
        if (error instanceof NotSent) return notSent(error.message);
        throw error;
      }
    },

    checkDeliveries: async () => {
      try {
        await checkReceipts();
      } catch (error) {
        if (!(error instanceof NotSent)) throw error;
        console.error(`Push receipts not checked: ${error.message}`);
      }
    },
  };
};
