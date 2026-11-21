import type { MemberId } from "@kin/shared";
import { z } from "zod";
import type { PushDelivery, PushNotification } from "./core";
import type { PushNotifier } from "./ports";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const SEND_TIMEOUT_MS = 15_000;
// Expo's push service takes at most 100 messages per request:
// https://docs.expo.dev/push-notifications/sending-notifications/
const MESSAGES_PER_REQUEST = 100;

export type ExpoPushNotifierConfig = {
  readonly devicesOf: (memberId: MemberId) => Promise<readonly string[]>;
  readonly accessToken?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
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

const inChunks = <T>(items: readonly T[], size: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const timeoutAfter = (ms: number) =>
  new Promise<never>((_, reject) => {
    setTimeout(() => reject(new NotSent("timeout")), ms).unref();
  });

export const makeExpoPushNotifier = (config: ExpoPushNotifierConfig): PushNotifier => {
  const fetchFrom = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? SEND_TIMEOUT_MS;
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
      await Promise.all(inChunks(devices, MESSAGES_PER_REQUEST).map((chunk) => ticketsFor(chunk, notification)))
    ).flatMap(({ data }) => data);
    if (tickets.some((ticket) => ticket.status === "ok")) return "sent";
    const [refusal] = tickets.flatMap((ticket) => (ticket.status === "error" ? [ticket.details?.error] : []));
    return notSent(refusal ?? "refused");
  };

  return {
    send: async (memberId, notification) => {
      const devices = await config.devicesOf(memberId);
      if (devices.length === 0) return "no-devices";
      try {
        return await Promise.race([deliver(devices, notification), timeoutAfter(timeoutMs)]);
      } catch (error) {
        if (error instanceof NotSent) return notSent(error.message);
        throw error;
      }
    },
  };
};
