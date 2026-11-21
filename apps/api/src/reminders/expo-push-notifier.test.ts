import { DeviceToken, HouseholdId, MemberId } from "@kin/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import type { DeviceTokensRepository } from "../devices/ports";
import { makeExpoPushNotifier } from "./expo-push-notifier";

const householdId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const meetingSoon = { title: "Kin", body: "Your meeting starts in an hour." };
const samsPhone = DeviceToken.parse("ExponentPushToken[sams-phone]");
const samsTablet = DeviceToken.parse("ExponentPushToken[sams-tablet]");

type Received = {
  readonly url: string;
  readonly headers: Headers;
  readonly redirect: RequestInit["redirect"];
  readonly messages: readonly unknown[];
};
type Reply = (messages: readonly unknown[]) => Response | Promise<Response>;

const ticketsFor = (messages: readonly unknown[], ticket: object) =>
  Response.json({ data: messages.map(() => ticket) });
const allAccepted: Reply = (messages) => ticketsFor(messages, { status: "ok", id: "ticket" });

const makeStandInExpoService = (reply: Reply = allAccepted) => {
  const received: Received[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const messages = JSON.parse(String(init?.body)) as unknown[];
    received.push({ url: String(input), headers: new Headers(init?.headers), redirect: init?.redirect, messages });
    const signal = init?.signal;
    if (!signal) return reply(messages);
    signal.throwIfAborted();
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    return Promise.race([reply(messages), aborted]);
  };
  return { fetch: fetch as typeof globalThis.fetch, received };
};

type DeviceLookup = Pick<DeviceTokensRepository, "tokensOf">;

const samHolds = async (newestLast: readonly DeviceToken[]): Promise<DeviceLookup> => {
  const deviceTokens = makeFakeDeviceTokensRepository();
  for (const [minute, token] of newestLast.entries()) {
    await deviceTokens.register(householdId, { token, memberId: samId, registeredAt: new Date(Date.UTC(2026, 10, 21, 12, minute)) });
  }
  return deviceTokens;
};

const notifierOver = async (
  service: ReturnType<typeof makeStandInExpoService>,
  deviceTokens?: DeviceLookup,
) =>
  makeExpoPushNotifier({
    deviceTokens: deviceTokens ?? (await samHolds([samsTablet, samsPhone])),
    accessToken: "expo-access-token",
    fetch: service.fetch,
    timeoutMs: 50,
    lookupTimeoutMs: 50,
  });

const sendToSam = async (service: ReturnType<typeof makeStandInExpoService>, deviceTokens?: DeviceLookup) =>
  (await notifierOver(service, deviceTokens)).send(samId, meetingSoon);

// A spy: the log is the only place the adapter reports Expo's error code, and it stays out of the test output.
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("Expo push notifier", () => {
  it("sends the notification to each of the Member's devices through Expo's push service", async () => {
    const service = makeStandInExpoService();

    expect(await sendToSam(service)).toBe("sent");
    expect(service.received).toHaveLength(1);
    expect(service.received[0]?.url).toBe("https://exp.host/--/api/v2/push/send");
    expect(service.received[0]?.headers.get("authorization")).toBe("Bearer expo-access-token");
    expect(service.received[0]?.headers.get("content-type")).toBe("application/json");
    expect(service.received[0]?.redirect).toBe("error");
    expect(service.received[0]?.messages).toEqual([
      { to: samsPhone, title: "Kin", body: "Your meeting starts in an hour.", sound: "default" },
      { to: samsTablet, title: "Kin", body: "Your meeting starts in an hour.", sound: "default" },
    ]);
  });

  it("asks Expo nothing for a Member with no devices", async () => {
    const service = makeStandInExpoService();

    expect(await sendToSam(service, await samHolds([]))).toBe("no-devices");
    expect(service.received).toEqual([]);
  });

  it.each<[string, DeviceLookup["tokensOf"]]>([
    ["fails", async () => Promise.reject(new Error("devices store down: kin-db.internal"))],
    [
      "throws before it starts",
      () => {
        throw new Error("devices store down: kin-db.internal");
      },
    ],
    ["never answers", () => new Promise(() => {})],
  ])("is not sent when looking up the Member's devices %s, and logs only that", async (_, tokensOf) => {
    const service = makeStandInExpoService();

    expect(await sendToSam(service, { tokensOf })).toBe("not-sent");
    expect(vi.mocked(console.error).mock.calls).toEqual([["Push not sent: devices-unavailable"]]);
    expect(service.received).toEqual([]);
  });

  it("sends at most 100 messages a request, as Expo allows", async () => {
    const service = makeStandInExpoService();
    const devices = Array.from({ length: 150 }, (_, i) => DeviceToken.parse(`ExponentPushToken[device-${i}]`));

    expect(await sendToSam(service, await samHolds(devices))).toBe("sent");
    expect(service.received.map(({ messages }) => messages.length)).toEqual([100, 50]);
  });

  it("counts as sent when Expo accepted it for at least one device", async () => {
    const service = makeStandInExpoService((messages) =>
      Response.json({
        data: [
          { status: "error", message: "not registered", details: { error: "DeviceNotRegistered" } },
          ...messages.slice(1).map(() => ({ status: "ok", id: "ticket" })),
        ],
      }),
    );

    expect(await sendToSam(service)).toBe("sent");
  });

  it("is not sent when Expo refused it for every device, and logs only the error code", async () => {
    const service = makeStandInExpoService((messages) =>
      ticketsFor(messages, { status: "error", message: `"${samsPhone}" is not registered`, details: { error: "DeviceNotRegistered" } }),
    );

    expect(await sendToSam(service)).toBe("not-sent");
    expect(console.error).toHaveBeenCalledWith("Push not sent: DeviceNotRegistered");
  });

  it.each([
    ["an error status", () => new Response("Service unavailable", { status: 503 }), "503"],
    ["a body it can't read", () => Response.json({ unexpected: true }), "unreadable-response"],
    ["a failed connection", () => Promise.reject(new TypeError("fetch failed")), "unreachable"],
    ["no answer in time", () => new Promise<Response>(() => {}), "timeout"],
  ])("is not sent when Expo answers with %s", async (_, reply, code) => {
    const service = makeStandInExpoService(reply);

    expect(await sendToSam(service)).toBe("not-sent");
    expect(console.error).toHaveBeenCalledWith(`Push not sent: ${code}`);
  });
});
