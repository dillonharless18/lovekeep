import { DeviceToken, MINUTE_MS } from "@lovekeep/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import type { DeviceTokensRepository } from "../devices/ports";
import { awaiting, tokensOf } from "../testing/device-tokens";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { alexAndSam, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { makeExpoPushNotifier } from "./expo-push-notifier";

const meetingSoon = { title: "Lovekeep", body: "Your meeting starts in an hour." };
const samsPhone = DeviceToken.parse("ExponentPushToken[sams-phone]");
const samsTablet = DeviceToken.parse("ExponentPushToken[sams-tablet]");
const sentAt = new Date("2026-11-21T17:00:00.000Z");
const registeredAtMinute = (minute: number) => new Date(Date.UTC(2026, 10, 21, 12, minute));
const receiptsReady = new Date(sentAt.getTime() + 15 * MINUTE_MS);
const receiptsDiscarded = new Date(sentAt.getTime() + 24 * 60 * MINUTE_MS + 1);
const sendUrl = "https://exp.host/--/api/v2/push/send";
const receiptsUrl = "https://exp.host/--/api/v2/push/getReceipts";

type Message = { readonly to: string; readonly data?: unknown };
type Received = {
  readonly url: string;
  readonly headers: Headers;
  readonly redirect: RequestInit["redirect"];
  readonly body: unknown;
};
type Answer = Response | Promise<Response>;
type Replies = {
  readonly send?: (messages: readonly Message[], signal?: AbortSignal) => Answer;
  readonly receipts?: (ids: readonly string[], signal?: AbortSignal) => Answer;
};

const receiptIdFor = (token: string) => `receipt:${token}`;
const ticketsFor = (messages: readonly Message[], ticket: (message: Message) => object) =>
  Response.json({ data: messages.map(ticket) });
const allAccepted = (messages: readonly Message[]) =>
  ticketsFor(messages, ({ to }) => ({ status: "ok", id: receiptIdFor(to) }));
const notRegistered = { status: "error", message: "not registered", details: { error: "DeviceNotRegistered" } };
const asJson = { headers: { "content-type": "application/json" } };
const answerWhoseBodyBreaksOnAbort = (signal?: AbortSignal) =>
  new Response(
    new ReadableStream({
      start: (controller) => {
        signal?.addEventListener("abort", () => controller.error(signal.reason), { once: true });
      },
    }),
    asJson,
  );
const answerThatBreaksOff = () =>
  new Response(
    new ReadableStream({
      start: (controller) => controller.error(new TypeError("terminated")),
    }),
    asJson,
  );
const answerThatStopsOnceRead = (answer: unknown, stopping: AbortController) =>
  new Response(
    new ReadableStream(
      {
        pull: (controller) => {
          controller.enqueue(new TextEncoder().encode(JSON.stringify(answer)));
          stopping.abort();
          controller.close();
        },
      },
      { highWaterMark: 0 },
    ),
    asJson,
  );
const receiptsAllOk = (ids: readonly string[]) =>
  Response.json({ data: Object.fromEntries(ids.map((id) => [id, { status: "ok" }])) });

const makeStandInExpoService = (replies: Replies = {}) => {
  const received: Received[] = [];
  const replyTo = (url: string, body: unknown, signal?: AbortSignal): Answer =>
    url === receiptsUrl
      ? (replies.receipts ?? receiptsAllOk)((body as { ids: string[] }).ids, signal)
      : (replies.send ?? allAccepted)(body as Message[], signal);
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
    return Promise.race([replyTo(url, body, signal), aborted]);
  };
  return {
    fetch: fetch as typeof globalThis.fetch,
    received,
    sends: () => received.filter(({ url }) => url === sendUrl).map(({ body }) => body as readonly Message[]),
    receiptRequests: () => received.filter(({ url }) => url === receiptsUrl),
  };
};

const failingFirstNonEmptyCall = <Item>(work: (items: readonly Item[]) => Promise<void>, failure: Error) => {
  let failed = false;
  return async (items: readonly Item[]) => {
    if (!failed && items.length > 0) {
      failed = true;
      throw failure;
    }
    await work(items);
  };
};

const samHolds = async (newestLast: readonly DeviceToken[]) => {
  const deviceTokens = makeFakeDeviceTokensRepository({ householdsRepository: makeFakeHouseholdsRepository([alexAndSam]) });
  const registrations = new Map(newestLast.map((token, minute) => [token, registeredAtMinute(minute)]));
  for (const [token, registeredAt] of registrations) {
    await deviceTokens.register(alexAndSam, { token, memberId: samId, registeredAt });
  }
  const registeredAt = (token: DeviceToken) => {
    const at = registrations.get(token);
    if (!at) throw new Error("Sam doesn't hold that Device");
    return at;
  };
  return { deviceTokens, registeredAt };
};

const setUp = async (
  options: {
    readonly replies?: Replies;
    readonly devices?: readonly DeviceToken[];
    readonly breakDeviceStore?: (store: DeviceTokensRepository) => Partial<DeviceTokensRepository>;
    readonly timeoutMs?: number;
  } = {},
) => {
  const service = makeStandInExpoService(options.replies);
  const { deviceTokens, registeredAt } = await samHolds(options.devices ?? [samsTablet, samsPhone]);
  const clock = makeFakeClock(sentAt);
  const notifier = makeExpoPushNotifier({
    deviceTokens: {
      ...deviceTokens,
      ...options.breakDeviceStore?.(deviceTokens),
    },
    clock,
    accessToken: "expo-access-token",
    fetch: service.fetch,
    timeoutMs: options.timeoutMs ?? 50,
    lookupTimeoutMs: 50,
  });
  const awaited = () => deviceTokens.awaitingReceipts(receiptsDiscarded, 10_000);
  return { service, deviceTokens, registeredAt, clock, notifier, awaited, sendToSam: () => notifier.send(samId, meetingSoon) };
};

// A spy: the log is the only place the adapter reports Expo's error code, and it stays out of the test output.
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const failures: readonly [string, (answering: unknown, signal?: AbortSignal) => Answer, string][] = [
  ["an error status", () => new Response("Service unavailable", { status: 503 }), "503"],
  ["a body it can't read", () => Response.json({ unexpected: true }), "unreadable-response"],
  ["a body that isn't JSON", () => new Response("<html>", asJson), "unreadable-response"],
  ["a failed connection", () => Promise.reject(new TypeError("fetch failed")), "unreachable"],
  ["an answer that breaks off", answerThatBreaksOff, "unreachable"],
  ["no answer in time", () => new Promise<Response>(() => {}), "timeout"],
  ["an answer still arriving after the time limit", (_, signal) => answerWhoseBodyBreaksOnAbort(signal), "timeout"],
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
        { to: samsPhone, title: "Lovekeep", body: "Your meeting starts in an hour.", sound: "default" },
        { to: samsTablet, title: "Lovekeep", body: "Your meeting starts in an hour.", sound: "default" },
      ],
    ]);
  });

  it("sends what a notification opens as its data, for the app to follow a tap", async () => {
    const { service, notifier } = await setUp();
    const opens = { kind: "summary", meetingId: firstMeetingId } as const;

    await notifier.send(samId, { ...meetingSoon, opens });

    expect(service.sends()[0]?.map((message) => message.data)).toEqual([{ opens }, { opens }]);
  });

  it("asks Expo nothing for a Member with no devices", async () => {
    const { service, sendToSam } = await setUp({ devices: [] });

    expect(await sendToSam()).toBe("no-devices");
    expect(service.received).toEqual([]);
  });

  it.each<[string, DeviceTokensRepository["devicesOf"]]>([
    ["fails", async () => Promise.reject(new Error("devices store down: lovekeep-db.internal"))],
    [
      "throws before it starts",
      () => {
        throw new Error("devices store down: lovekeep-db.internal");
      },
    ],
    ["never answers", () => new Promise(() => {})],
  ])("is not sent when looking up the Member's devices %s, and logs only that", async (_, devicesOf) => {
    const { service, sendToSam } = await setUp({ breakDeviceStore: () => ({ devicesOf }) });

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
      replies: { send: (messages) => ticketsFor(messages, ({ to }) => (to === samsPhone ? notRegistered : { status: "ok", id: receiptIdFor(to) })) },
    });

    expect(await sendToSam()).toBe("sent");
    expect(await tokensOf(deviceTokens, samId)).toEqual([samsTablet]);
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

    expect(await tokensOf(deviceTokens, samId)).toContain(samsPhone);
  });

  it("keeps a Device registered again while the push was under way by a process whose clock reads earlier", async () => {
    const { deviceTokens, sendToSam } = await setUp({
      replies: {
        send: async (messages) => {
          const behindBySeconds = new Date(sentAt.getTime() - 2_000);
          await deviceTokens.register(alexAndSam, { token: samsPhone, memberId: samId, registeredAt: behindBySeconds });
          return ticketsFor(messages, () => notRegistered);
        },
      },
    });

    await sendToSam();

    expect(await tokensOf(deviceTokens, samId)).toContain(samsPhone);
  });

  it("still counts as sent when the gone Devices can't be forgotten, and logs only that", async () => {
    const { sendToSam } = await setUp({
      replies: { send: (messages) => ticketsFor(messages, ({ to }) => (to === samsPhone ? notRegistered : { status: "ok", id: receiptIdFor(to) })) },
      breakDeviceStore: () => ({ forget: async () => Promise.reject(new Error("devices store down")) }),
    });

    expect(await sendToSam()).toBe("sent");
    expect(vi.mocked(console.error).mock.calls).toEqual([["Devices not forgotten: devices-unavailable"]]);
  });

  it("still awaits the receipts when the gone Devices can't be forgotten, and forgets them when the receipts can't be awaited", async () => {
    const oneGone = (messages: readonly Message[]) =>
      ticketsFor(messages, ({ to }) => (to === samsPhone ? notRegistered : { status: "ok", id: receiptIdFor(to) }));
    const forgetBroken = await setUp({ replies: { send: oneGone }, breakDeviceStore: () => ({ forget: async () => Promise.reject(new Error("down")) }) });
    const awaitBroken = await setUp({ replies: { send: oneGone }, breakDeviceStore: () => ({ awaitReceipts: async () => Promise.reject(new Error("down")) }) });

    await forgetBroken.sendToSam();
    await awaitBroken.sendToSam();

    expect((await forgetBroken.awaited()).map(({ receiptId }) => receiptId)).toEqual([receiptIdFor(samsTablet)]);
    expect(await tokensOf(awaitBroken.deviceTokens, samId)).toEqual([samsTablet]);
    expect(console.error).toHaveBeenCalledWith("Push receipts not awaited: devices-unavailable");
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
    expect(await tokensOf(deviceTokens, samId)).toEqual([samsPhone, samsTablet]);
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
    it("awaits a receipt for each message Expo accepted, as of the send's start", async () => {
      const { awaited, sendToSam, registeredAt } = await setUp();

      await sendToSam();

      expect(await awaited()).toEqual([
        awaiting(receiptIdFor(samsPhone), samsPhone, registeredAt(samsPhone), sentAt),
        awaiting(receiptIdFor(samsTablet), samsTablet, registeredAt(samsTablet), sentAt),
      ]);
    });

    it("asks for no receipts before Expo has them ready", async () => {
      const { service, clock, notifier, sendToSam } = await setUp();
      await sendToSam();

      clock.set(new Date(receiptsReady.getTime() - 1));
      await notifier.checkDeliveries();

      expect(service.receiptRequests()).toEqual([]);
    });

    it("asks Expo for the ready receipts, then forgets the Devices it reports gone and settles what it answered", async () => {
      const { service, clock, deviceTokens, notifier, awaited, sendToSam } = await setUp({
        replies: {
          receipts: (ids) =>
            Response.json({ data: Object.fromEntries(ids.map((id) => [id, id === receiptIdFor(samsPhone) ? notRegistered : { status: "ok" }])) }),
        },
      });
      await sendToSam();

      clock.set(receiptsReady);
      await notifier.checkDeliveries();

      const [request] = service.receiptRequests();
      expect(request?.headers.get("authorization")).toBe("Bearer expo-access-token");
      expect(request?.redirect).toBe("error");
      expect(request?.body).toEqual({ ids: [receiptIdFor(samsPhone), receiptIdFor(samsTablet)] });
      expect(await tokensOf(deviceTokens, samId)).toEqual([samsTablet]);
      expect(await awaited()).toEqual([]);
      expect(console.error).not.toHaveBeenCalled();
    });

    it("logs each asked receipt's error code once a check, never the token, Expo's message or a code that isn't a name", async () => {
      const failed = (error: string) => ({ status: "error", message: `${samsPhone} failed`, details: { error } });
      const { clock, deviceTokens, notifier, sendToSam } = await setUp({
        replies: { receipts: ([phone = "", tablet = ""]) => Response.json({ data: { [phone]: failed("InvalidCredentials"), [tablet]: failed(`${samsPhone}\nForged`), unasked: failed("Unasked") } }) },
      });
      await sendToSam();

      clock.set(receiptsReady);
      await notifier.checkDeliveries();

      expect(vi.mocked(console.error).mock.calls).toEqual([["Push receipt errors: InvalidCredentials, failed"]]);
      expect(await tokensOf(deviceTokens, samId)).toEqual([samsPhone, samsTablet]);
    });

    it("asks for at most 1,000 receipts at once, as Expo allows", async () => {
      const { service, clock, deviceTokens, notifier, registeredAt } = await setUp();
      await deviceTokens.awaitReceipts(
        Array.from({ length: 1_001 }, (_, i) => awaiting(`receipt-${i}`, samsPhone, registeredAt(samsPhone), sentAt)),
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
      await notifier.checkDeliveries(new AbortController().signal);

      expect(await awaited()).toHaveLength(2);
      expect(console.error).toHaveBeenCalledWith(`Push receipts not checked: ${code}`);
    });

    it("settles receipts Expo no longer keeps without asking for them, even while Expo fails", async () => {
      const { service, clock, deviceTokens, notifier, awaited, registeredAt } = await setUp({
        replies: { receipts: () => new Response("Service unavailable", { status: 503 }) },
      });
      const fresh = awaiting("receipt-fresh", samsPhone, registeredAt(samsPhone), new Date(sentAt.getTime() + 1));
      await deviceTokens.awaitReceipts([awaiting("receipt-expired", samsPhone, registeredAt(samsPhone), sentAt), fresh]);

      clock.set(receiptsDiscarded);
      await notifier.checkDeliveries();

      expect(await awaited()).toEqual([fresh]);
      expect(service.receiptRequests().map(({ body }) => body)).toEqual([{ ids: ["receipt-fresh"] }]);
    });

    it("checks no receipts while the device store is unavailable, and logs only that", async () => {
      const { service, clock, notifier, sendToSam } = await setUp({ breakDeviceStore: () => ({ awaitingReceipts: () => new Promise(() => {}) }) });
      await sendToSam();

      clock.set(receiptsReady);
      await notifier.checkDeliveries();

      expect(service.receiptRequests()).toEqual([]);
      expect(console.error).toHaveBeenCalledWith("Push receipts not checked: devices-unavailable");
    });

    it("asks Expo for no receipts once stopping", async () => {
      const { service, clock, notifier, sendToSam } = await setUp();
      await sendToSam();
      clock.set(receiptsReady);

      await notifier.checkDeliveries(AbortSignal.abort());

      expect(service.receiptRequests()).toEqual([]);
      expect(console.error).not.toHaveBeenCalled();
    });

    it("keeps a gone Device's receipt awaited until the Device is forgotten, so a failed forget is tried again", async () => {
      const { clock, deviceTokens, notifier, awaited, sendToSam } = await setUp({
        devices: [samsPhone],
        replies: { receipts: (ids) => Response.json({ data: Object.fromEntries(ids.map((id) => [id, notRegistered])) }) },
        breakDeviceStore: (store) => ({
          forget: failingFirstNonEmptyCall(store.forget, new TypeError("connection to Postgres lost")),
        }),
      });
      await sendToSam();
      clock.set(receiptsReady);

      await notifier.checkDeliveries();
      expect(await awaited()).toHaveLength(1);
      expect(await tokensOf(deviceTokens, samId)).toEqual([samsPhone]);

      await notifier.checkDeliveries();
      expect(await tokensOf(deviceTokens, samId)).toEqual([]);
      expect(await awaited()).toEqual([]);
    });

    it("forgets and settles nothing when stopped as Expo's answer is read", async () => {
      const stopping = new AbortController();
      const { clock, deviceTokens, notifier, awaited, sendToSam } = await setUp({
        devices: [samsPhone],
        replies: {
          receipts: (ids) =>
            answerThatStopsOnceRead({ data: Object.fromEntries(ids.map((id) => [id, notRegistered])) }, stopping),
        },
      });
      await sendToSam();
      clock.set(receiptsReady);

      await notifier.checkDeliveries(stopping.signal);

      expect(await tokensOf(deviceTokens, samId)).toEqual([samsPhone]);
      expect(await awaited()).toHaveLength(1);
      expect(console.error).not.toHaveBeenCalled();
    });

    it.each<[string, (stopping: AbortController) => NonNullable<Replies["receipts"]>]>([
      [
        "during the receipts request",
        (stopping) => () => {
          stopping.abort();
          return new Promise<Response>(() => {});
        },
      ],
      [
        "while reading Expo's answer",
        (stopping) => (_, signal) => {
          setTimeout(() => stopping.abort(), 0);
          return answerWhoseBodyBreaksOnAbort(signal);
        },
      ],
    ])("ends the check quietly when stopped %s, and keeps the receipts awaited", async (_, stoppingReply) => {
      const stopping = new AbortController();
      const { clock, notifier, awaited, sendToSam } = await setUp({
        timeoutMs: 60_000,
        replies: { receipts: stoppingReply(stopping) },
      });
      await sendToSam();
      clock.set(receiptsReady);

      await notifier.checkDeliveries(stopping.signal);

      expect(await awaited()).toHaveLength(2);
      expect(console.error).not.toHaveBeenCalled();
    });
  });
});
