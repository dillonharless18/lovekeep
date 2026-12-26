/// <reference types="node" />
import { DEV_IDENTITY_TOKENS, DEV_UNTRANSCRIBABLE_AUDIO, DeviceToken, PhoneId, type UploadSlotView } from "@kin/shared";
import { spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { resolve } from "node:path";
import { makeHttpKinApi } from "./http-kin-api";
import { aCodeNobodyMade, describeKinApi, someActionItemId, someImportantDateId, someMeetingId, someMemberId, someTopicId, someWaitingJoinId } from "./kin-api.shared-suite";
import type { KinApi } from "./ports";

jest.setTimeout(30_000);

const phone = PhoneId.parse("a1000000-0000-4000-8000-000000000001");
const anotherPhone = PhoneId.parse("a2000000-0000-4000-8000-000000000002");

const apiDirectory = resolve(__dirname, "../../../api");
const tsx = resolve(__dirname, "../../../../node_modules/.bin/tsx");

const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer();
    probe.listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });

const startApi = async () => {
  const port = await freePort();
  const api = spawn(tsx, ["src/main.ts"], {
    cwd: apiDirectory,
    env: { ...process.env, KIN_ADAPTERS: "fakes", PORT: String(port) },
  });
  await new Promise<void>((ready, failed) => {
    api.stdout.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("listening")) ready();
    });
    api.on("exit", (code) => failed(new Error(`API exited with ${code}`)));
  });
  return {
    url: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise<void>((stopped) => {
        api.once("exit", () => stopped());
        api.kill();
      }),
  };
};

const uploadThrough = async (slot: UploadSlotView, audio: Uint8Array) => {
  const response = await fetch(slot.url, { method: slot.method, headers: slot.headers, body: Buffer.from(audio) });
  return response.status === 201 ? "stored" : "refused";
};

describeKinApi(
  "HTTP adapter against the API on fakes",
  async () => {
    const { url, stop } = await startApi();
    return {
      api: makeHttpKinApi(url, async () => phone),
      onAnotherPhone: makeHttpKinApi(url, async () => anotherPhone),
      now: () => new Date(),
      identityTokens: DEV_IDENTITY_TOKENS,
      stop,
      uploadThrough,
      untranscribableAudio: DEV_UNTRANSCRIBABLE_AUDIO,
    };
  },
  { requestsPerMinute: 120 },
);

type StrangerAnswer = {
  readonly status: number;
  readonly contentType: string;
  readonly body: string;
};

const startStranger = async () => {
  let answer: StrangerAnswer = { status: 404, contentType: "text/plain", body: "" };
  const server = createHttpServer((_, response) => {
    response.writeHead(answer.status, { "content-type": answer.contentType });
    response.end(answer.body);
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const { port } = server.address() as AddressInfo;
  return {
    apiAnswering: (next: StrangerAnswer) => {
      answer = next;
      return makeHttpKinApi(`http://127.0.0.1:${port}`, async () => undefined);
    },
    stop: () => new Promise<void>((stopped) => server.close(() => stopped())),
  };
};

const momsBirthday = { kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 } as const;
const someDeviceToken = DeviceToken.parse("ExponentPushToken[some-phone]");

const callsThatReadA404 = [
  ["getHousehold", (api: KinApi) => api.getHousehold("any")],
  ["updateHousehold", (api: KinApi) => api.updateHousehold("any", { members: [] })],
  ["deleteHousehold", (api: KinApi) => api.deleteHousehold("any")],
  ["exportHousehold", (api: KinApi) => api.exportHousehold("any")],
  ["createHouseholdInvite", (api: KinApi) => api.createHouseholdInvite("any")],
  ["getHouseholdInvite", (api: KinApi) => api.getHouseholdInvite("any")],
  ["cancelHouseholdInvite", (api: KinApi) => api.cancelHouseholdInvite("any")],
  ["confirmWaitingJoin", (api: KinApi) => api.confirmWaitingJoin("any", someWaitingJoinId)],
  ["declineWaitingJoin", (api: KinApi) => api.declineWaitingJoin("any", someWaitingJoinId)],
  ["redeemJoinCode", (api: KinApi) => api.redeemJoinCode("any", aCodeNobodyMade)],
  ["getJoinProgress", (api: KinApi) => api.getJoinProgress("any")],
  ["withdrawWaitingJoin", (api: KinApi) => api.withdrawWaitingJoin("any")],
  ["listTopics", (api: KinApi) => api.listTopics("any")],
  ["addTopic", (api: KinApi) => api.addTopic("any", { text: "Daycare", private: false })],
  ["updateTopic", (api: KinApi) => api.updateTopic("any", someTopicId, { text: "Daycare" })],
  ["removeTopic", (api: KinApi) => api.removeTopic("any", someTopicId)],
  ["reorderTopics", (api: KinApi) => api.reorderTopics("any", [])],
  ["getMeetingSchedule", (api: KinApi) => api.getMeetingSchedule("any")],
  [
    "setMeetingSchedule",
    (api: KinApi) =>
      api.setMeetingSchedule("any", {
        cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
        time: "19:00",
      }),
  ],
  ["changeOccurrence", (api: KinApi) => api.changeOccurrence("any", "2026-11-03", { kind: "skip" })],
  ["startMeeting", (api: KinApi) => api.startMeeting("any")],
  ["recordConsent", (api: KinApi) => api.recordConsent("any", someMeetingId)],
  ["getMeeting", (api: KinApi) => api.getMeeting("any", someMeetingId)],
  ["endMeeting", (api: KinApi) => api.endMeeting("any", someMeetingId)],
  ["requestUploadSlot", (api: KinApi) => api.requestUploadSlot("any", someMeetingId)],
  ["confirmUpload", (api: KinApi) => api.confirmUpload("any", someMeetingId)],
  ["getAgenda", (api: KinApi) => api.getAgenda("any")],
  ["listActionItems", (api: KinApi) => api.listActionItems("any")],
  ["addActionItem", (api: KinApi) => api.addActionItem("any", { text: "Call", owner: someMemberId, dueOn: null })],
  [
    "updateActionItem",
    (api: KinApi) => api.updateActionItem("any", someActionItemId, { text: "Call", owner: someMemberId, dueOn: null }),
  ],
  ["removeActionItem", (api: KinApi) => api.removeActionItem("any", someActionItemId)],
  ["markActionItemDone", (api: KinApi) => api.markActionItemDone("any", someActionItemId)],
  ["reopenActionItem", (api: KinApi) => api.reopenActionItem("any", someActionItemId)],
  ["listImportantDates", (api: KinApi) => api.listImportantDates("any")],
  ["addImportantDate", (api: KinApi) => api.addImportantDate("any", momsBirthday)],
  [
    "updateImportantDate",
    (api: KinApi) => api.updateImportantDate("any", someImportantDateId, momsBirthday),
  ],
  ["removeImportantDate", (api: KinApi) => api.removeImportantDate("any", someImportantDateId)],
  ["registerDeviceToken", (api: KinApi) => api.registerDeviceToken("any", someDeviceToken)],
  ["unregisterDeviceToken", (api: KinApi) => api.unregisterDeviceToken("any", someDeviceToken)],
] as const;

describe("HTTP adapter answered by a server that isn't Kin", () => {
  let stranger: Awaited<ReturnType<typeof startStranger>>;
  beforeAll(async () => {
    stranger = await startStranger();
  });
  afterAll(async () => {
    await stranger.stop();
  });

  it.each([
    ["an empty body", { status: 404, contentType: "text/plain", body: "" }],
    ["a gateway's page", { status: 404, contentType: "text/html", body: "<h1>Not Found</h1>" }],
    ["an error Kin doesn't send", { status: 404, contentType: "application/json", body: '{"error":"not-found"}' }],
  ])("treats a 404 with %s as unreachable on every call", async (_, answer) => {
    const api = stranger.apiAnswering(answer);

    for (const [name, call] of callsThatReadA404) {
      expect([name, await call(api)]).toEqual([name, { ok: false, error: "unreachable" }]);
    }
  });

  it("treats a 2xx other than 204 as unreachable when deleting", async () => {
    const api = stranger.apiAnswering({
      status: 200,
      contentType: "text/html",
      body: "<h1>Sign in to the Wi-Fi</h1>",
    });

    expect(await api.deleteHousehold("any")).toEqual({ ok: false, error: "unreachable" });
    expect(await api.removeTopic("any", someTopicId)).toEqual({ ok: false, error: "unreachable" });
    expect(await api.cancelHouseholdInvite("any")).toEqual({ ok: false, error: "unreachable" });
    expect(await api.confirmWaitingJoin("any", someWaitingJoinId)).toEqual({ ok: false, error: "unreachable" });
    expect(await api.declineWaitingJoin("any", someWaitingJoinId)).toEqual({ ok: false, error: "unreachable" });
    expect(await api.withdrawWaitingJoin("any")).toEqual({ ok: false, error: "unreachable" });
    expect(await api.removeActionItem("any", someActionItemId)).toEqual({ ok: false, error: "unreachable" });
    expect(await api.chooseActionItemOwner("any", someActionItemId, someMemberId)).toEqual({ ok: false, error: "unreachable" });
    expect(await api.markActionItemDone("any", someActionItemId)).toEqual({ ok: false, error: "unreachable" });
    expect(await api.reopenActionItem("any", someActionItemId)).toEqual({ ok: false, error: "unreachable" });
    expect(await api.removeImportantDate("any", someImportantDateId)).toEqual({
      ok: false,
      error: "unreachable",
    });
    expect(await api.registerDeviceToken("any", someDeviceToken)).toEqual({ ok: false, error: "unreachable" });
    expect(await api.unregisterDeviceToken("any", someDeviceToken)).toEqual({ ok: false, error: "unreachable" });
  });

  it.each([
    ["an empty body", { status: 401, contentType: "text/plain", body: "" }],
    ["a portal's page", { status: 401, contentType: "text/html", body: "<h1>Sign in to the Wi-Fi</h1>" }],
    ["the app's name for it", { status: 401, contentType: "application/json", body: '{"error":"signed-out"}' }],
  ])("treats a 401 with %s as unreachable when unregistering", async (_, answer) => {
    expect(await stranger.apiAnswering(answer).unregisterDeviceToken("any", someDeviceToken)).toEqual({
      ok: false,
      error: "unreachable",
    });
  });

  it("reads a 429 on unregistering as rate-limited", async () => {
    const api = stranger.apiAnswering({ status: 429, contentType: "application/json", body: '{"error":"rate-limited"}' });

    expect(await api.unregisterDeviceToken("any", someDeviceToken)).toEqual({ ok: false, error: "rate-limited" });
  });

  const json = (status: number, body: string) => ({ status, contentType: "application/json", body });

  it.each([
    [json(429, '{"error":"too-many-meetings-today"}'), "too-many-meetings-today"],
    [json(429, '{"error":"rate-limited"}'), "unreachable"],
  ])("reads starting a Meeting's %j as %s", async (answer, error) => {
    expect(await stranger.apiAnswering(answer).startMeeting("any")).toEqual({ ok: false, error });
  });

  it("reads a 409 on recording Consent as a Meeting that's already over", async () => {
    const api = stranger.apiAnswering(json(409, '{"error":"meeting-not-in-progress"}'));

    expect(await api.recordConsent("any", someMeetingId)).toEqual({ ok: false, error: "meeting-not-in-progress" });
  });

  it.each([
    [json(429, '{"error":"too-many-meetings-today"}'), "too-many-meetings-today"],
    [json(429, '{"error":"rate-limited"}'), "unreachable"],
    [{ status: 429, contentType: "text/plain", body: "" }, "unreachable"],
    [{ status: 403, contentType: "text/html", body: "<h1>Forbidden</h1>" }, "unreachable"],
    [{ status: 422, contentType: "text/plain", body: "" }, "unreachable"],
    [json(409, '{"error":"consent-missing"}'), "consent-missing"],
    [json(409, '{"error":"meeting-not-in-progress"}'), "meeting-not-in-progress"],
    [json(403, '{"error":"not-recording-member"}'), "not-recording-member"],
    [json(402, '{"error":"no-entitlement"}'), "no-entitlement"],
    [{ status: 402, contentType: "text/plain", body: "" }, "unreachable"],
    [{ status: 401, contentType: "text/html", body: "<h1>Sign in to the Wi-Fi</h1>" }, "unreachable"],
    [{ status: 401, contentType: "text/plain", body: "" }, "unreachable"],
    [json(401, '{"error":"not-signed-in"}'), "signed-out"],
  ])("reads an upload slot's %j as %s", async (answer, error) => {
    expect(await stranger.apiAnswering(answer).requestUploadSlot("any", someMeetingId)).toEqual({ ok: false, error });
  });

  it.each([
    [json(409, '{"error":"already-waiting-to-join"}'), "already-waiting-to-join"],
    [json(409, '{"error":"already-in-this-household"}'), "already-in-this-household"],
    [json(409, '{"error":"household-already-set-up"}'), "household-already-set-up"],
    [json(422, '{"error":"join-code-not-valid"}'), "join-code-not-valid"],
    [{ status: 422, contentType: "text/html", body: "<h1>Unprocessable</h1>" }, "unreachable"],
    [{ status: 401, contentType: "text/html", body: "<h1>Sign in to the Wi-Fi</h1>" }, "unreachable"],
    [json(401, '{"error":"not-signed-in"}'), "signed-out"],
    [json(429, '{"error":"rate-limited"}'), "rate-limited"],
  ])("reads redeeming a join code's %j as %s", async (answer, error) => {
    expect(await stranger.apiAnswering(answer).redeemJoinCode("any", aCodeNobodyMade)).toEqual({ ok: false, error });
  });

  it.each([
    [json(422, '{"error":"audio-too-large"}'), "audio-too-large"],
    [json(402, '{"error":"no-entitlement"}'), "no-entitlement"],
    [json(409, '{"error":"audio-not-uploaded"}'), "audio-not-uploaded"],
    [json(409, '{"error":"consent-missing"}'), "consent-missing"],
    [json(403, '{"error":"not-recording-member"}'), "not-recording-member"],
    [{ status: 403, contentType: "text/html", body: "<h1>Forbidden</h1>" }, "unreachable"],
    [{ status: 422, contentType: "text/plain", body: "" }, "unreachable"],
    [{ status: 429, contentType: "text/plain", body: "" }, "unreachable"],
    [{ status: 401, contentType: "text/html", body: "<h1>Sign in to the Wi-Fi</h1>" }, "unreachable"],
    [{ status: 401, contentType: "text/plain", body: "" }, "unreachable"],
    [json(401, '{"error":"not-signed-in"}'), "signed-out"],
  ])("reads a confirm's %j as %s", async (answer, error) => {
    expect(await stranger.apiAnswering(answer).confirmUpload("any", someMeetingId)).toEqual({ ok: false, error });
  });

  it.each([
    [{ status: 401, contentType: "text/html", body: "<h1>Sign in to the Wi-Fi</h1>" }, "unreachable"],
    [{ status: 401, contentType: "text/plain", body: "" }, "unreachable"],
    [json(401, '{"error":"not-signed-in"}'), "signed-out"],
    [{ status: 404, contentType: "text/html", body: "<h1>Not found</h1>" }, "unreachable"],
    [json(404, '{"error":"action-item-not-found"}'), "action-item-not-found"],
    [json(409, '{"error":"action-item-added-by-hand"}'), "action-item-added-by-hand"],
    [json(422, '{"error":"member-not-in-household"}'), "member-not-in-household"],
  ])("reads a chosen owner's %j as %s", async (answer, error) => {
    expect(await stranger.apiAnswering(answer).chooseActionItemOwner("any", someActionItemId, someMemberId)).toEqual({ ok: false, error });
  });

  it.each([
    [{ status: 401, contentType: "text/html", body: "<h1>Sign in to the Wi-Fi</h1>" }, "unreachable"],
    [{ status: 401, contentType: "text/plain", body: "" }, "unreachable"],
    [json(401, '{"error":"not-signed-in"}'), "signed-out"],
  ])("reads %j as %s on every read Home makes by itself", async (answer, error) => {
    const api = stranger.apiAnswering(answer);

    expect(await api.getHousehold("any")).toEqual({ ok: false, error });
    expect(await api.listTopics("any")).toEqual({ ok: false, error });
    expect(await api.getAgenda("any")).toEqual({ ok: false, error });
    expect(await api.getMeeting("any", someMeetingId)).toEqual({ ok: false, error });
    expect(await api.endMeeting("any", someMeetingId)).toEqual({ ok: false, error });
    expect(await api.listPastMeetings("any")).toEqual({ ok: false, error });
    expect(await api.getSummary("any", someMeetingId)).toEqual({ ok: false, error });
    expect(await api.listActionItems("any")).toEqual({ ok: false, error });
    expect(await api.getHouseholdInvite("any")).toEqual({ ok: false, error });
    expect(await api.getJoinProgress("any")).toEqual({ ok: false, error });
  });

  it.each([
    [{ status: 403, contentType: "text/html", body: "<h1>Forbidden</h1>" }, "unreachable"],
    [json(403, '{"error":"not-topic-author"}'), "not-topic-author"],
  ])("reads %j as %s for a Topic's privacy", async (answer, error) => {
    const api = stranger.apiAnswering(answer);

    expect(await api.addTopic("any", { text: "Daycare costs", private: true, author: someMemberId })).toEqual({ ok: false, error });
    expect(await api.updateTopic("any", someTopicId, { private: true })).toEqual({ ok: false, error });
  });

  it.each([
    [{ status: 422, contentType: "text/html", body: "<h1>Unprocessable</h1>" }, "unreachable"],
    [json(422, '{"error":"member-not-in-household"}'), "member-not-in-household"],
  ])("reads %j as %s for a new Topic's author", async (answer, error) => {
    const api = stranger.apiAnswering(answer);

    expect(await api.addTopic("any", { text: "Daycare costs", private: false, author: someMemberId })).toEqual({ ok: false, error });
  });

  it("reads a 409 as the Household keeping as many dates as Kin allows", async () => {
    const api = stranger.apiAnswering({
      status: 409,
      contentType: "application/json",
      body: '{"error":"too-many-important-dates"}',
    });

    expect(await api.addImportantDate("any", momsBirthday)).toEqual({
      ok: false,
      error: "too-many-important-dates",
    });
  });
});
