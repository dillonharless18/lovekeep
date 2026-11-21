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
const receiptsReady = new Date(sentAt.getTime() + 15 * MINUTE_MS);
const receiptsDiscarded = new Date(sentAt.getTime() + 24 * 60 * MINUTE_MS + 1);
const sendUrl = "https://exp.host/--/api/v2/push/send";
const receiptsUrl = "https://exp.host/--/api/v2/push/getReceipts";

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
  readonly receipts?: (ids: readonly string[]) => Answer;
};

const ticketIdFor = (token: string) => `ticket:${token}`;
const ticketsFor = (messages: readonly Message[], ticket: (message: Message) => object) =>
  Response.json({ data: messages.map(ticket) });
const allAccepted = (messages: readonly Message[]) =>
  ticketsFor(messages, ({ to }) => ({ status: "ok", id: ticketIdFor(to) }));
const notRegistered = { status: "error", message: "not registered", details: { error: "DeviceNotRegistered" } };
const receiptsAllOk = (ids: readonly string[]) =>
  Response.json({ data: Object.fromEntries(ids.map((id) => [id, { status: "ok" }])) });

const makeStandInExpoService = (replies: Replies = {}) => {
  const received: Received[] = [];
  const replyTo = (url: string, body: unknown): Answer =>
    url === receiptsUrl
      ? (replies.receipts ?? receiptsAllOk)((body as { ids: string[] }).ids)
      : (replies.send ?? allAccepted)(body as Message[]);
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body)) as unknown;
    received.push({ url, headers: new Headers(init?.headers), redirect: init?.redirect, body });
    const signal = init?.signal;
    if (!signal) return replyTo(url, body);
    signal.throwIfAborted();
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    return Promise.race([replyTo(url, body), aborted]);
  };
  const to = (url: string) => received.filter((request) => request.url === url);
  return {
    fetch: fetch as typeof globalThis.fetch,
    received,
    sends: () => to(sendUrl).map(({ body }) => body as readonly Message[]),
    receiptRequests: () => to(receiptsUrl),
  };
};
type StandInExpoService = ReturnType<typeof makeStandInExpoService>;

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
  const awaited = () => deviceTokens.awaitingReceipts(receiptsDiscarded, 10_000);
  return { service, deviceTokens, clock, notifier, awaited, sendToSam: () => notifier.send(samId, meetingSoon) };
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

  it("is not sent when Expo refused it for every device, and logs only the error code", async () => {
    const { sendToSam } = await setUp({
      replies: { send: (messages) => ticketsFor(messages, () => ({ ...notRegistered, message: `"${samsPhone}" is not registered` })) },
    });

    expect(await sendToSam()).toBe("not-sent");
    expect(console.error).toHaveBeenCalledWith("Push not sent: DeviceNotRegistered");
  });

  it.each([
    ...failures,
    ["a ticket for each message it didn't send", () => Response.json({ data: [] }), "unreadable-response"],
  ] as const)("is not sent when Expo answers with %s", async (_, reply, code) => {
    const { sendToSam } = await setUp({ replies: { send: reply } });

    expect(await sendToSam()).toBe("not-sent");
    expect(console.error).toHaveBeenCalledWith(`Push not sent: ${code}`);
  });

  describe("receipts", () => {
    it("awaits Expo's receipt for each message it accepted", async () => {
      const { awaited, sendToSam } = await setUp();

      await sendToSam();

      expect(await awaited()).toEqual([
        { ticketId: ticketIdFor(samsPhone), token: samsPhone, sentAt },
        { ticketId: ticketIdFor(samsTablet), token: samsTablet, sentAt },
      ]);
    });

    it("asks for no receipts before Expo has them ready", async () => {
      const { service, clock, notifier, awaited, sendToSam } = await setUp();
      await sendToSam();

      clock.set(new Date(receiptsReady.getTime() - 1));
      await notifier.checkDeliveries();

      expect(service.receiptRequests()).toEqual([]);
      expect(await awaited()).toHaveLength(2);
    });

    it("checks the receipts once they're ready, forgets devices Expo reports gone, and settles the rest", async () => {
      const { service, clock, deviceTokens, notifier, awaited, sendToSam } = await setUp({
        replies: {
          receipts: (ids) =>
            Response.json({
              data: Object.fromEntries(ids.map((id) => [id, id === ticketIdFor(samsPhone) ? notRegistered : { status: "ok" }])),
            }),
        },
      });
      await sendToSam();

      clock.set(receiptsReady);
      await notifier.checkDeliveries();

      const [request] = service.receiptRequests();
      expect(request?.headers.get("authorization")).toBe("Bearer expo-access-token");
      expect(request?.redirect).toBe("error");
      expect(request?.body).toEqual({ ids: [ticketIdFor(samsPhone), ticketIdFor(samsTablet)] });
      expect(await deviceTokens.tokensOf(samId)).toEqual([samsTablet]);
      expect(await awaited()).toEqual([]);
    });

    it("keeps awaiting a receipt Expo hasn't got yet, until Expo would no longer keep it", async () => {
      const { clock, notifier, awaited, sendToSam } = await setUp({
        replies: { receipts: () => Response.json({ data: {} }) },
      });
      await sendToSam();

      clock.set(receiptsReady);
      await notifier.checkDeliveries();
      expect(await awaited()).toHaveLength(2);

      clock.set(receiptsDiscarded);
      await notifier.checkDeliveries();
      expect(await awaited()).toEqual([]);
    });

    it("asks for at most 1,000 receipts at once, as Expo allows", async () => {
      const { service, clock, deviceTokens, notifier } = await setUp();
      await deviceTokens.awaitReceipts(
        Array.from({ length: 1_001 }, (_, i) => ({ ticketId: `ticket-${i}`, token: samsPhone, sentAt })),
      );

      clock.set(receiptsReady);
      await notifier.checkDeliveries();
      await notifier.checkDeliveries();

      expect(service.receiptRequests().map(({ body }) => (body as { ids: string[] }).ids.length)).toEqual([1_000, 1]);
    });

    it.each(failures)("keeps awaiting the receipts when Expo answers with %s, and logs only that", async (_, reply, code) => {
      const { clock, notifier, awaited, sendToSam } = await setUp({ replies: { receipts: reply } });
      await sendToSam();

      clock.set(receiptsReady);
      await notifier.checkDeliveries();

      expect(await awaited()).toHaveLength(2);
      expect(console.error).toHaveBeenCalledWith(`Push receipts not checked: ${code}`);
    });

    it("checks no receipts while the device store is unavailable, and logs only that", async () => {
      const { service, clock, notifier, sendToSam } = await setUp({
        breakDeviceStore: { awaitingReceipts: () => new Promise(() => {}) },
      });
      await sendToSam();

      clock.set(receiptsReady);
      await notifier.checkDeliveries();

      expect(service.receiptRequests()).toEqual([]);
      expect(console.error).toHaveBeenCalledWith("Push receipts not checked: devices-unavailable");
    });

    it("still counts as sent when the receipts can't be awaited, and logs only that", async () => {
      const { sendToSam } = await setUp({
        breakDeviceStore: { awaitReceipts: async () => Promise.reject(new Error("devices store down")) },
      });

      expect(await sendToSam()).toBe("sent");
      expect(vi.mocked(console.error).mock.calls).toEqual([["Push receipts not awaited: devices-unavailable"]]);
    });
  });
});
