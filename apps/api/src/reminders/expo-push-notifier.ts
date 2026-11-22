import type { DeviceToken, MemberId } from "@kin/shared";
import { z } from "zod";
import type { Clock } from "../clock/ports";
import type { DeviceTokensRepository } from "../devices/ports";
import { batchesOf, devicesGone, type DeviceAnswer, type PushDelivery, type PushNotification } from "./core";
import type { PushNotifier } from "./ports";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const SEND_TIMEOUT_MS = 15_000;
const DEVICE_LOOKUP_TIMEOUT_MS = 5_000;
// Expo's push service takes at most 100 messages per request, and answers
// DeviceNotRegistered for a token it will no longer deliver to:
// https://docs.expo.dev/push-notifications/sending-notifications/
const MESSAGES_PER_REQUEST = 100;
const DEVICE_NOT_REGISTERED = "DeviceNotRegistered";

export type ExpoPushNotifierConfig = {
  readonly deviceTokens: Pick<DeviceTokensRepository, "tokensOf" | "forget">;
  readonly clock: Clock;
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
type PushTicket = z.infer<typeof PushTickets>["data"][number];

const answerTo = (ticket: PushTicket): DeviceAnswer["answer"] => {
  if (ticket.status === "ok") return "accepted";
  return ticket.details?.error === DEVICE_NOT_REGISTERED ? "device-gone" : "refused";
};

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

  const ticketsFor = async (devices: readonly DeviceToken[], notification: PushNotification) => {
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
    if (!tickets.success || tickets.data.data.length !== devices.length) throw new NotSent("unreadable-response");
    return tickets.data.data;
  };

  const forgetGone = async (push: { readonly memberId: MemberId; readonly sentAt: Date }, answers: readonly DeviceAnswer[]) => {
    try {
      await inDeviceStore(() => deviceTokens.forget(devicesGone(push, answers)));
    } catch (error) {
      if (!(error instanceof NotSent)) throw error;
      console.error(`Devices not forgotten: ${error.message}`);
    }
  };

  const deliver = async (
    push: { readonly memberId: MemberId; readonly sentAt: Date },
    devices: readonly DeviceToken[],
    notification: PushNotification,
  ): Promise<PushDelivery> => {
    const tickets = (
      await Promise.all(batchesOf(devices, MESSAGES_PER_REQUEST).map((chunk) => ticketsFor(chunk, notification)))
    ).flat();
    const answers = tickets.flatMap((ticket, i) => {
      const token = devices[i];
      return token ? [{ token, answer: answerTo(ticket) }] : [];
    });
    await forgetGone(push, answers);
    if (answers.some(({ answer }) => answer === "accepted")) return "sent";
    const [refusal] = tickets.flatMap((ticket) => (ticket.status === "error" ? [ticket.details?.error] : []));
    return notSent(refusal ?? "refused");
  };

  return {
    send: async (memberId, notification) => {
      const sentAt = clock.now();
      try {
        const devices = await inDeviceStore(() => deviceTokens.tokensOf(memberId));
        if (devices.length === 0) return "no-devices";
        return await deliver({ memberId, sentAt }, devices, notification);
      } catch (error) {
        if (error instanceof NotSent) return notSent(error.message);
        throw error;
      }
    },
  };
};
