/// <reference types="node" />
import { DEV_IDENTITY_TOKENS, DEV_UNTRANSCRIBABLE_AUDIO, DeviceToken, PhoneId, type UploadSlotView } from "@lovekeep/shared";
import { createServer as createHttpServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { startApi } from "../test-support/api-process";
import { makeHttpLovekeepApi } from "./http-lovekeep-api";
import { aCodeNobodyMade, describeLovekeepApi, someActionItemId, someImportantDateId, someMeetingId, someMemberId, someTopicId, someWaitingJoinId } from "./lovekeep-api.shared-suite";
import type { LovekeepApi } from "./ports";

jest.setTimeout(30_000);

const phone = PhoneId.parse("a1000000-0000-4000-8000-000000000001");
const anotherPhone = PhoneId.parse("a2000000-0000-4000-8000-000000000002");

const uploadThrough = async (slot: UploadSlotView, audio: Uint8Array) => {
  const response = await fetch(slot.url, { method: slot.method, headers: slot.headers, body: Buffer.from(audio) });
  return response.status === 201 ? "stored" : "refused";
};

describeLovekeepApi(
  "HTTP adapter against the API on fakes",
  async () => {
    const { url, stop } = await startApi();
    return {
      api: makeHttpLovekeepApi(url, async () => phone),
      onAnotherPhone: makeHttpLovekeepApi(url, async () => anotherPhone),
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

const serveAnswers = async (answerTo: RequestListener) => {
  const server = createHttpServer(answerTo);
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const { port } = server.address() as AddressInfo;
  return {
    api: makeHttpLovekeepApi(`http://127.0.0.1:${port}`, async () => undefined),
    stop: () => new Promise<void>((stopped) => server.close(() => stopped())),
  };
};

const startStranger = async () => {
  let answer: StrangerAnswer = { status: 404, contentType: "text/plain", body: "" };
  const { api, stop } = await serveAnswers((_, response) => {
    response.writeHead(answer.status, { "content-type": answer.contentType });
    response.end(answer.body);
  });
  return {
    apiAnswering: (next: StrangerAnswer) => {
      answer = next;
      return api;
    },
    stop,
  };
};

const startApiThatOnlyKnowsRecording = () =>
  serveAnswers(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    const accepted = body === "" || "recording" in JSON.parse(body);
    response.writeHead(accepted ? 201 : 400, { "content-type": "application/json" });
    response.end(JSON.stringify(accepted ? slotFromAnOlderApi : { error: "invalid-request" }));
  });

const slotFromAnOlderApi: UploadSlotView = {
  slotNumber: 1,
  url: "https://audio.example/meeting?slot=1",
  method: "PUT",
  headers: {},
  expiresAt: "2026-11-21T15:15:00.000Z",
};

const momsBirthday = { kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 } as const;
const someDeviceToken = DeviceToken.parse("ExponentPushToken[some-phone]");

const callsThatReadA404 = [
  ["getHousehold", (api: LovekeepApi) => api.getHousehold("any")],
  ["updateHousehold", (api: LovekeepApi) => api.updateHousehold("any", { members: [] })],
  ["setLoveLanguages", (api: LovekeepApi) => api.setLoveLanguages("any", someMemberId, [])],
  ["leaveHousehold", (api: LovekeepApi) => api.leaveHousehold("any")],
  ["deleteHousehold", (api: LovekeepApi) => api.deleteHousehold("any")],
  ["exportHousehold", (api: LovekeepApi) => api.exportHousehold("any")],
  ["createHouseholdInvite", (api: LovekeepApi) => api.createHouseholdInvite("any")],
  ["getHouseholdInvite", (api: LovekeepApi) => api.getHouseholdInvite("any")],
  ["cancelHouseholdInvite", (api: LovekeepApi) => api.cancelHouseholdInvite("any")],
  ["confirmWaitingJoin", (api: LovekeepApi) => api.confirmWaitingJoin("any", someWaitingJoinId)],
  ["declineWaitingJoin", (api: LovekeepApi) => api.declineWaitingJoin("any", someWaitingJoinId)],
  ["redeemJoinCode", (api: LovekeepApi) => api.redeemJoinCode("any", aCodeNobodyMade)],
  ["getJoinProgress", (api: LovekeepApi) => api.getJoinProgress("any")],
  ["withdrawWaitingJoin", (api: LovekeepApi) => api.withdrawWaitingJoin("any")],
  ["listTopics", (api: LovekeepApi) => api.listTopics("any")],
  ["addTopic", (api: LovekeepApi) => api.addTopic("any", { text: "Daycare", private: false })],
  ["updateTopic", (api: LovekeepApi) => api.updateTopic("any", someTopicId, { text: "Daycare" })],
  ["removeTopic", (api: LovekeepApi) => api.removeTopic("any", someTopicId)],
  ["reorderTopics", (api: LovekeepApi) => api.reorderTopics("any", [])],
  ["getMeetingSchedule", (api: LovekeepApi) => api.getMeetingSchedule("any")],
  [
    "setMeetingSchedule",
    (api: LovekeepApi) =>
      api.setMeetingSchedule("any", {
        cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
        time: "19:00",
      }),
  ],
  ["changeOccurrence", (api: LovekeepApi) => api.changeOccurrence("any", "2026-11-03", { kind: "skip" })],
  ["startMeeting", (api: LovekeepApi) => api.startMeeting("any")],
  ["recordConsent", (api: LovekeepApi) => api.recordConsent("any", someMeetingId)],
  ["revealPrivateTopics", (api: LovekeepApi) => api.revealPrivateTopics("any", someMeetingId)],
  ["getMeeting", (api: LovekeepApi) => api.getMeeting("any", someMeetingId)],
  ["endMeeting", (api: LovekeepApi) => api.endMeeting("any", someMeetingId)],
  ["requestUploadSlot", (api: LovekeepApi) => api.requestUploadSlot("any", someMeetingId)],
  ["confirmUpload", (api: LovekeepApi) => api.confirmUpload("any", someMeetingId)],
  ["getAgenda", (api: LovekeepApi) => api.getAgenda("any")],
  ["listActionItems", (api: LovekeepApi) => api.listActionItems("any")],
  ["addActionItem", (api: LovekeepApi) => api.addActionItem("any", { text: "Call", owner: someMemberId, dueOn: null })],
  [
    "updateActionItem",
    (api: LovekeepApi) => api.updateActionItem("any", someActionItemId, { text: "Call", owner: someMemberId, dueOn: null }),
  ],
  ["removeActionItem", (api: LovekeepApi) => api.removeActionItem("any", someActionItemId)],
  ["markActionItemDone", (api: LovekeepApi) => api.markActionItemDone("any", someActionItemId)],
  ["reopenActionItem", (api: LovekeepApi) => api.reopenActionItem("any", someActionItemId)],
  ["listImportantDates", (api: LovekeepApi) => api.listImportantDates("any")],
  ["addImportantDate", (api: LovekeepApi) => api.addImportantDate("any", momsBirthday)],
  [
    "updateImportantDate",
    (api: LovekeepApi) => api.updateImportantDate("any", someImportantDateId, momsBirthday),
  ],
  ["removeImportantDate", (api: LovekeepApi) => api.removeImportantDate("any", someImportantDateId)],
  ["registerDeviceToken", (api: LovekeepApi) => api.registerDeviceToken("any", someDeviceToken)],
  ["unregisterDeviceToken", (api: LovekeepApi) => api.unregisterDeviceToken("any", someDeviceToken)],
] as const;

describe("HTTP adapter answered by an older API, which tells no slot number and refuses a body that names no recording", () => {
  it("opens a slot for a request that has no slot to follow, and for one that names its recording", async () => {
    const { api, stop } = await startApiThatOnlyKnowsRecording();

    const answers = [
      await api.requestUploadSlot("any", someMeetingId, { after: undefined }),
      await api.requestUploadSlot("any", someMeetingId, { recording: 1, after: 1 }),
    ];
    await stop();

    expect(answers).toEqual([1, 2].map(() => ({ ok: true, value: slotFromAnOlderApi })));
  });
});

describe("HTTP adapter answered by a server that isn't Lovekeep", () => {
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
    ["an error Lovekeep doesn't send", { status: 404, contentType: "application/json", body: '{"error":"not-found"}' }],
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

  it.each(["other-member-linked", "household-changed"])("reads which 409 refused a deletion: %s", async (error) => {
    expect(await stranger.apiAnswering(json(409, JSON.stringify({ error }))).deleteHousehold("any")).toEqual({ ok: false, error });
  });

  it("reads a 409 on a new invite as a Household being deleted when it says so", async () => {
    const api = stranger.apiAnswering(json(409, '{"error":"household-being-deleted"}'));
    expect(await api.createHouseholdInvite("any")).toEqual({ ok: false, error: "household-being-deleted" });
  });

  const nameless = (status: number) => ({ status, contentType: "text/plain", body: "" });
  const householdCalls = {
    updateHousehold: (api: LovekeepApi) => api.updateHousehold("any", { members: [] }),
    setLoveLanguages: (api: LovekeepApi) => api.setLoveLanguages("any", someMemberId, []),
    leaveHousehold: (api: LovekeepApi) => api.leaveHousehold("any"),
    deleteHousehold: (api: LovekeepApi) => api.deleteHousehold("any"),
    createHouseholdInvite: (api: LovekeepApi) => api.createHouseholdInvite("any"),
    getHouseholdInvite: (api: LovekeepApi) => api.getHouseholdInvite("any"),
    cancelHouseholdInvite: (api: LovekeepApi) => api.cancelHouseholdInvite("any"),
    confirmWaitingJoin: (api: LovekeepApi) => api.confirmWaitingJoin("any", someWaitingJoinId),
    declineWaitingJoin: (api: LovekeepApi) => api.declineWaitingJoin("any", someWaitingJoinId),
  };

  it.each<[keyof typeof householdCalls, { status: number; contentType: string; body: string }, string]>([
    ["updateHousehold", nameless(401), "signed-out"],
    ["updateHousehold", json(404, '{"error":"household-not-set-up"}'), "household-not-set-up"],
    ["updateHousehold", nameless(422), "member-not-in-household"],
    ["updateHousehold", json(403, '{"error":"email-owned-by-member"}'), "unreachable"],
    ["setLoveLanguages", nameless(401), "signed-out"],
    ["setLoveLanguages", nameless(403), "unreachable"],
    ["setLoveLanguages", json(403, '{"error":"love-languages-owned-by-member"}'), "love-languages-owned-by-member"],
    ["setLoveLanguages", json(409, '{"error":"household-changed"}'), "household-changed"],
    ["setLoveLanguages", nameless(422), "member-not-in-household"],
    ["setLoveLanguages", nameless(429), "rate-limited"],
    ["leaveHousehold", nameless(401), "signed-out"],
    ["leaveHousehold", json(404, '{"error":"household-not-set-up"}'), "household-not-set-up"],
    ["leaveHousehold", nameless(409), "last-linked-member"],
    ["deleteHousehold", nameless(401), "signed-out"],
    ["deleteHousehold", json(404, '{"error":"household-not-set-up"}'), "household-not-set-up"],
    ["deleteHousehold", nameless(409), "unreachable"],
    ["createHouseholdInvite", nameless(401), "signed-out"],
    ["createHouseholdInvite", json(404, '{"error":"household-not-set-up"}'), "household-not-set-up"],
    ["createHouseholdInvite", json(409, '{"error":"every-member-linked"}'), "every-member-linked"],
    ["createHouseholdInvite", json(409, '{"error":"several-members-unlinked"}'), "several-members-unlinked"],
    ["createHouseholdInvite", nameless(409), "unreachable"],
    ["createHouseholdInvite", nameless(429), "rate-limited"],
    ["getHouseholdInvite", nameless(401), "unreachable"],
    ["getHouseholdInvite", json(401, '{"error":"not-signed-in"}'), "signed-out"],
    ["getHouseholdInvite", json(404, '{"error":"no-household-invite"}'), "no-household-invite"],
    ["getHouseholdInvite", json(404, '{"error":"household-not-set-up"}'), "household-not-set-up"],
    ["cancelHouseholdInvite", nameless(401), "signed-out"],
    ["cancelHouseholdInvite", json(404, '{"error":"no-household-invite"}'), "no-household-invite"],
    ["cancelHouseholdInvite", json(404, '{"error":"household-not-set-up"}'), "household-not-set-up"],
    ["confirmWaitingJoin", nameless(401), "signed-out"],
    ["confirmWaitingJoin", json(404, '{"error":"no-waiting-join"}'), "no-waiting-join"],
    ["confirmWaitingJoin", json(404, '{"error":"household-not-set-up"}'), "household-not-set-up"],
    ["declineWaitingJoin", nameless(401), "signed-out"],
    ["declineWaitingJoin", json(404, '{"error":"no-waiting-join"}'), "no-waiting-join"],
    ["declineWaitingJoin", json(404, '{"error":"household-not-set-up"}'), "household-not-set-up"],
  ])("reads %s's %j as %s", async (call, answer, error) => {
    expect(await householdCalls[call](stranger.apiAnswering(answer))).toEqual({ ok: false, error });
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

  it("reads a 409 as the Household keeping as many dates as Lovekeep allows", async () => {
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
