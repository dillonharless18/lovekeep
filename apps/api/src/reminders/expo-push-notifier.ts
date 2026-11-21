import { z } from "zod";
import type { DeviceTokensRepository } from "../devices/ports";
import { batchesOf, type PushDelivery, type PushNotification } from "./core";
import type { PushNotifier } from "./ports";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const SEND_TIMEOUT_MS = 15_000;
const DEVICE_LOOKUP_TIMEOUT_MS = 5_000;
// Expo's push service takes at most 100 messages per request:
// https://docs.expo.dev/push-notifications/sending-notifications/
const MESSAGES_PER_REQUEST = 100;

export type ExpoPushNotifierConfig = {
  readonly deviceTokens: Pick<DeviceTokensRepository, "tokensOf">;
  readonly accessToken?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  readonly lookupTimeoutMs?: number;
};

const PushTickets = z.object({
  data: z.array(
    z.union([
      z.object({ status: z.literal("ok") }),
      z.object({ status: z.literal("error"), details: z.object({ error: z.string().optional() }).optional() }),
    ]),
  ),
});
type PushTickets = z.infer<typeof PushTickets>;

class NotSent extends Error {}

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
  const fetchFrom = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? SEND_TIMEOUT_MS;
  const lookupTimeoutMs = config.lookupTimeoutMs ?? DEVICE_LOOKUP_TIMEOUT_MS;
  const headers = {
    accept: "application/json",
    "content-type": "application/json",
    ...(config.accessToken ? { authorization: `Bearer ${config.accessToken}` } : {}),
  };

  const ticketsFor = async (devices: readonly string[], notification: PushNotification): Promise<PushTickets> => {
    const messages = devices.map((to) => ({ to, title: notification.title, body: notification.body, sound: "default" }));
    const response = await fetchFrom(EXPO_PUSH_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(messages),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((error: unknown) => {
      throw new NotSent(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "unreachable");
    });
    if (!response.ok) throw new NotSent(String(response.status));
    const tickets = PushTickets.safeParse(await response.json().catch(() => undefined));
    if (!tickets.success) throw new NotSent("unreadable-response");
    return tickets.data;
  };

  const deliver = async (devices: readonly string[], notification: PushNotification): Promise<PushDelivery> => {
    const tickets = (
      await Promise.all(batchesOf(devices, MESSAGES_PER_REQUEST).map((chunk) => ticketsFor(chunk, notification)))
    ).flatMap(({ data }) => data);
    if (tickets.some((ticket) => ticket.status === "ok")) return "sent";
    const [refusal] = tickets.flatMap((ticket) => (ticket.status === "error" ? [ticket.details?.error] : []));
    return notSent(refusal ?? "refused");
  };

  return {
    send: async (memberId, notification) => {
      try {
        const devices = await within(lookupTimeoutMs, () => config.deviceTokens.tokensOf(memberId)).catch(() => {
          throw new NotSent("devices-unavailable");
        });
        if (devices.length === 0) return "no-devices";
        return await deliver(devices, notification);
      } catch (error) {
        if (error instanceof NotSent) return notSent(error.message);
        throw error;
      }
    },
  };
};
