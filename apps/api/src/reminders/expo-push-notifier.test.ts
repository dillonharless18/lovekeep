import { DeviceToken, MINUTE_MS } from "@kin/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import type { DeviceTokensRepository } from "../devices/ports";
import { alexAndSam, samId } from "../testing/households";
import { makeExpoPushNotifier } from "./expo-push-notifier";

const meetingSoon = { title: "Kin", body: "Your meeting starts in an hour." };
const samsPhone = DeviceToken.parse("ExponentPushToken[sams-phone]");
const samsTablet = DeviceToken.parse("ExponentPushToken[sams-tablet]");
const sentAt = new Date("2026-11-21T17:00:00.000Z");
const sendUrl = "https://exp.host/--/api/v2/push/send";

type Message = { readonly to: string };
type Received = {
  readonly url: string;
  readonly headers: Headers;
  readonly redirect: RequestInit["redirect"];
  readonly body: unknown;
};
type Answer = Response | Promise<Response>;
type Replies = {
  readonly send?: (messages: readonly Message[]) => Answer;
};

const ticketIdFor = (token: string) => `ticket:${token}`;
const ticketsFor = (messages: readonly Message[], ticket: (message: Message) => object) =>
  Response.json({ data: messages.map(ticket) });
const allAccepted = (messages: readonly Message[]) =>
  ticketsFor(messages, ({ to }) => ({ status: "ok", id: ticketIdFor(to) }));
const notRegistered = { status: "error", message: "not registered", details: { error: "DeviceNotRegistered" } };

const makeStandInExpoService = (replies: Replies = {}) => {
  const received: Received[] = [];
  const replyTo = (body: unknown): Answer => (replies.send ?? allAccepted)(body as Message[]);
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body)) as unknown;
    received.push({ url, headers: new Headers(init?.headers), redirect: init?.redirect, body });
    const signal = init?.signal;
    if (!signal) return replyTo(body);
    signal.throwIfAborted();
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    return Promise.race([replyTo(body), aborted]);
  };
  return {
    fetch: fetch as typeof globalThis.fetch,
    received,
    sends: () => received.map(({ body }) => body as readonly Message[]),
  };
};

const samHolds = async (newestLast: readonly DeviceToken[]) => {
  const deviceTokens = makeFakeDeviceTokensRepository();
  for (const [minute, token] of newestLast.entries()) {
    await deviceTokens.register(alexAndSam, { token, memberId: samId, registeredAt: new Date(Date.UTC(2026, 10, 21, 12, minute)) });
  }
  return deviceTokens;
};

const setUp = async (
  options: {
    readonly replies?: Replies;
    readonly devices?: readonly DeviceToken[];
    readonly breakDeviceStore?: Partial<DeviceTokensRepository>;
  } = {},
) => {
  const service = makeStandInExpoService(options.replies);
  const deviceTokens = await samHolds(options.devices ?? [samsTablet, samsPhone]);
  const clock = makeFakeClock(sentAt);
  const notifier = makeExpoPushNotifier({
    deviceTokens: { ...deviceTokens, ...options.breakDeviceStore },
    clock,
    accessToken: "expo-access-token",
    fetch: service.fetch,
    timeoutMs: 50,
    lookupTimeoutMs: 50,
  });
  return { service, deviceTokens, clock, notifier, sendToSam: () => notifier.send(samId, meetingSoon) };
};

// A spy: the log is the only place the adapter reports Expo's error code, and it stays out of the test output.
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const failures: readonly [string, (...args: readonly unknown[]) => Answer, string][] = [
  ["an error status", () => new Response("Service unavailable", { status: 503 }), "503"],
  ["a body it can't read", () => Response.json({ unexpected: true }), "unreadable-response"],
  ["a failed connection", () => Promise.reject(new TypeError("fetch failed")), "unreachable"],
  ["no answer in time", () => new Promise<Response>(() => {}), "timeout"],
];

describe("Expo push notifier", () => {
  it("sends the notification to each of the Member's devices through Expo's push service", async () => {
    const { service, sendToSam } = await setUp();

    expect(await sendToSam()).toBe("sent");
    expect(service.received).toHaveLength(1);
    expect(service.received[0]?.url).toBe(sendUrl);
    expect(service.received[0]?.headers.get("authorization")).toBe("Bearer expo-access-token");
    expect(service.received[0]?.headers.get("content-type")).toBe("application/json");
    expect(service.received[0]?.redirect).toBe("error");
    expect(service.sends()).toEqual([
      [
        { to: samsPhone, title: "Kin", body: "Your meeting starts in an hour.", sound: "default" },
        { to: samsTablet, title: "Kin", body: "Your meeting starts in an hour.", sound: "default" },
      ],
    ]);
  });

  it("asks Expo nothing for a Member with no devices", async () => {
    const { service, sendToSam } = await setUp({ devices: [] });

    expect(await sendToSam()).toBe("no-devices");
    expect(service.received).toEqual([]);
  });

  it.each<[string, DeviceTokensRepository["tokensOf"]]>([
    ["fails", async () => Promise.reject(new Error("devices store down: kin-db.internal"))],
    [
      "throws before it starts",
      () => {
        throw new Error("devices store down: kin-db.internal");
      },
    ],
    ["never answers", () => new Promise(() => {})],
  ])("is not sent when looking up the Member's devices %s, and logs only that", async (_, tokensOf) => {
    const { service, sendToSam } = await setUp({ breakDeviceStore: { tokensOf } });

    expect(await sendToSam()).toBe("not-sent");
    expect(vi.mocked(console.error).mock.calls).toEqual([["Push not sent: devices-unavailable"]]);
    expect(service.received).toEqual([]);
  });

  it("sends at most 100 messages a request, as Expo allows", async () => {
    const devices = Array.from({ length: 150 }, (_, i) => DeviceToken.parse(`ExponentPushToken[device-${i}]`));
    const { service, sendToSam } = await setUp({ devices });

    expect(await sendToSam()).toBe("sent");
    expect(service.sends().map((messages) => messages.length)).toEqual([100, 50]);
  });

  it("counts as sent when Expo accepted it for at least one device, and forgets a device Expo says isn't registered", async () => {
    const { deviceTokens, sendToSam } = await setUp({
      replies: { send: (messages) => ticketsFor(messages, ({ to }) => (to === samsPhone ? notRegistered : { status: "ok", id: ticketIdFor(to) })) },
    });

    expect(await sendToSam()).toBe("sent");
    expect(await deviceTokens.tokensOf(samId)).toEqual([samsTablet]);
  });

  it("keeps a Device registered again while the push was under way", async () => {
    const { deviceTokens, clock, sendToSam } = await setUp({
      replies: {
        send: async (messages) => {
          clock.set(new Date(sentAt.getTime() + MINUTE_MS));
          await deviceTokens.register(alexAndSam, { token: samsPhone, memberId: samId, registeredAt: clock.now() });
          return ticketsFor(messages, () => notRegistered);
        },
      },
    });

    await sendToSam();

    expect(await deviceTokens.tokensOf(samId)).toContain(samsPhone);
  });

  it("still counts as sent when the gone Devices can't be forgotten, and logs only that", async () => {
    const { sendToSam } = await setUp({
      replies: { send: (messages) => ticketsFor(messages, ({ to }) => (to === samsPhone ? notRegistered : { status: "ok", id: ticketIdFor(to) })) },
      breakDeviceStore: { forget: async () => Promise.reject(new Error("devices store down")) },
    });

    expect(await sendToSam()).toBe("sent");
    expect(vi.mocked(console.error).mock.calls).toEqual([["Devices not forgotten: devices-unavailable"]]);
  });

  it("is not sent when Expo refused it for every device, and logs only the error code", async () => {
    const { sendToSam } = await setUp({
      replies: { send: (messages) => ticketsFor(messages, () => ({ ...notRegistered, message: `"${samsPhone}" is not registered` })) },
    });

    expect(await sendToSam()).toBe("not-sent");
    expect(console.error).toHaveBeenCalledWith("Push not sent: DeviceNotRegistered");
  });

  it("is not sent, and forgets no Device, when Expo refused every device for another reason than not registered", async () => {
    const rateExceeded = { status: "error", message: `"${samsPhone}" is over its rate`, details: { error: "MessageRateExceeded" } };
    const { deviceTokens, sendToSam } = await setUp({
      replies: { send: (messages) => ticketsFor(messages, ({ to }) => (to === samsPhone ? rateExceeded : { status: "error", message: "failed" })) },
    });

    expect(await sendToSam()).toBe("not-sent");
    expect(vi.mocked(console.error).mock.calls).toEqual([["Push not sent: MessageRateExceeded"]]);
    expect(await deviceTokens.tokensOf(samId)).toEqual([samsPhone, samsTablet]);
  });

  it.each([
    ...failures,
    ["a ticket for each message it didn't send", () => Response.json({ data: [] }), "unreadable-response"],
  ] as const)("is not sent when Expo answers with %s", async (_, reply, code) => {
    const { sendToSam } = await setUp({ replies: { send: reply } });

    expect(await sendToSam()).toBe("not-sent");
    expect(console.error).toHaveBeenCalledWith(`Push not sent: ${code}`);
  });
});
