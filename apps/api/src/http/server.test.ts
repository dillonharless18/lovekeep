import {
  ActionItemList,
  AgendaView,
  DeviceToken,
  EXPORTS_PER_MINUTE,
  HOUSEHOLD_EDITS_PER_MINUTE,
  HOUSEHOLD_INVITES_PER_HOUR,
  HouseholdExport,
  HouseholdId,
  HouseholdInviteView,
  HouseholdView,
  ImportantDateId,
  ImportantDateList,
  ImportantDateView,
  ListedActionItemView,
  MAX_AUDIO_BYTES,
  MAX_IMPORTANT_DATES,
  MAX_MEETINGS_PER_DAY,
  MAX_OPEN_TOPICS,
  MeetingId,
  MeetingScheduleSaved,
  MeetingScheduleView,
  MeetingView,
  type ProcessingFailureReason,
  MemberId,
  REDEEMS_PER_HOUR,
  NewHouseholdInvite,
  PastMeetings,
  SignInResponse,
  SummaryView,
  Transcript,
  TopicId,
  TopicInbox,
  TopicView,
  UploadSlotView,
  type IdentityProvider,
} from "@lovekeep/shared";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { InjectOptions, LightMyRequestResponse } from "fastify";
import { describe, expect, it, vi } from "vitest";
import { makeFakeActionItemsRepository } from "../action-items/fake-action-items-repository";
import { makeActionItems } from "../action-items/shell";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import { aMeetingsActionItemId, bookTheCabin } from "../testing/action-items";
import { tokensOf } from "../testing/device-tokens";
import { storeUploaded } from "../testing/meetings";
import { recording } from "../testing/recording";
import type { Household } from "../households/core";
import { alexAndSam as alexAndSamFixture, alexAndSamLinked, alexIdentity, jordanMember, samId, samIdentity } from "../testing/households";
import { makeAgenda } from "../agenda/shell";
import { makeFakeClock } from "../clock/fake-clock";
import { householdDataOwners } from "../composition/household-data-owners";
import { householdTimeZoneFollowers } from "../composition/household-time-zone-followers";
import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import { makeDevices } from "../devices/shell";
import { makeFakeHouseholdAccessRepository } from "../households/fake-household-access-repository";
import { makeFakeHouseholdInvitesRepository } from "../households/fake-household-invites-repository";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeJoinCodeGenerator } from "../households/fake-join-code-generator";
import { makeHouseholdInvites } from "../households/household-invites-shell";
import type { HouseholdDataOwner } from "../households/ports";
import { makeHouseholds } from "../households/shell";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeImportantDatesRepository } from "../important-dates/fake-important-dates-repository";
import { makeImportantDates } from "../important-dates/shell";
import { MAX_PROCESSING_ATTEMPTS, processingLease } from "../meetings/core";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { makeFakeCalendarInviteSender } from "../scheduling/fake-calendar-invite-sender";
import { makeFakeInviteSendLedger } from "../scheduling/fake-invite-send-ledger";
import { makeFakeMeetingSchedulesRepository } from "../scheduling/fake-meeting-schedules-repository";
import { makePreMeetingReminders } from "../scheduling/pre-meeting-reminders";
import { makeScheduling } from "../scheduling/shell";
import type { CallerAddressSource } from "../request-limits/core";
import { makeFakeRequestCounter } from "../request-limits/fake-request-counter";
import { makeRequestLimits } from "../request-limits/shell";
import { makeFakeIdentityVerifier } from "../sessions/fake-identity-verifier";
import type { Identity } from "../sessions/core";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeFakeTokenGenerator } from "../sessions/fake-token-generator";
import { makeSessions } from "../sessions/shell";
import { remindersOnFakes } from "../testing/reminders";
import { makeFakeSummariesRepository } from "../summaries/fake-summaries-repository";
import { makeSummaries } from "../summaries/shell";
import { summaryFixture } from "../testing/summaries";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";
import { makeTopics } from "../topics/shell";
import { nextRequestTo, openRawConnection, stalledJsonRequest } from "../testing/raw-connection";
import { alexsPhoneId as phone, alexsTabletId as tablet } from "../testing/phones";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import {
  BODY_LIMIT_BYTES,
  buildServer,
  REQUESTS_PER_MINUTE,
  SIGN_IN_ATTEMPTS_PER_MINUTE,
} from "./server";

const now = new Date("2026-11-01T09:30:00.000Z");
const lease = processingLease(now);
const A_MINUTE_IN_SECONDS = 60;
const A_QUARTER_OF_AN_HOUR_MS = 15 * 60 * 1000;
const A_WEEK_FROM_NOW = "2026-11-08T09:30:00.000Z";
const A_CODE_NOBODY_MADE = "ZZZZZ-ZZZZZ";

const alexAndSam = {
  yourName: "Alex",
  otherMembers: [{ name: "Sam", email: "sam@example.com" }],
  language: "en",
  timeZone: "America/New_York",
};

type Headers = { readonly authorization: string };

const makeTestServer = (
  options: {
    readonly sessionsRepository?: ReturnType<typeof makeFakeSessionsRepository>;
    readonly householdsRepository?: ReturnType<typeof makeFakeHouseholdsRepository>;
    readonly callerAddressSource?: CallerAddressSource;
    readonly requestTimeoutMs?: number;
    readonly servesHouseholdInvites?: boolean;
    readonly erasedFirst?: readonly HouseholdDataOwner[] | undefined;
    readonly erasedLast?: readonly HouseholdDataOwner[] | undefined;
  } = {},
) => {
  const identityVerifier = makeFakeIdentityVerifier();
  identityVerifier.register("alex-apple-token", { provider: "apple", subject: "apple-alex" });
  identityVerifier.register("jordan-apple-token", { provider: "apple", subject: "apple-jordan" });
  identityVerifier.register("alex-google-token", { provider: "google", subject: "google-alex" });
  identityVerifier.register("alex-google-token-later", {
    provider: "google",
    subject: "google-alex",
  });
  identityVerifier.register("lookalike-google-token", { provider: "google", subject: "apple-alex" });

  const sessionsRepository = options.sessionsRepository ?? makeFakeSessionsRepository();
  const sessions = makeSessions({
    identityVerifier,
    tokenGenerator: makeFakeTokenGenerator(),
    sessionsRepository,
  });
  const householdsRepository = options.householdsRepository ?? makeFakeHouseholdsRepository();
  const idGenerator = makeFakeIdGenerator();
  const clock = makeFakeClock(now);
  const meetingsRepository = makeFakeMeetingsRepository();
  const audioStore = makeFakeAudioStore(clock);
  const topicsRepository = makeFakeTopicsRepository({ householdsRepository });
  const topics = makeTopics({
    householdsRepository,
    topicsRepository,
    meetingsRepository,
    idGenerator,
    clock,
  });
  const { reminders, remindersRepository } = remindersOnFakes(clock);
  const calendars = makeFakeCalendarInviteSender();
  const meetingSchedulesRepository = makeFakeMeetingSchedulesRepository();
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: calendars,
    inviteSendLedger: makeFakeInviteSendLedger(),
    preMeetingReminders: makePreMeetingReminders({
      householdsRepository,
      meetingSchedulesRepository,
      reminders,
      clock,
    }),
    clock,
  });
  const entitlementProvider = makeFakeEntitlementProvider();
  const meetings = makeMeetings({ householdsRepository, meetingsRepository, audioStore, workQueue: makeIdleWorkQueue(), entitlementProvider, idGenerator, clock });
  const actionItemsRepository = makeFakeActionItemsRepository({ householdsRepository });
  const importantDatesRepository = makeFakeImportantDatesRepository();
  const importantDates = makeImportantDates({
    households: householdsRepository,
    importantDatesRepository,
    reminders,
    idGenerator,
    clock,
  });
  const deviceTokensRepository = makeFakeDeviceTokensRepository({ householdsRepository });
  const devices = makeDevices({ households: householdsRepository, deviceTokensRepository, clock });
  const summariesRepository = makeFakeSummariesRepository({ meetingsRepository });
  const summaries = makeSummaries({ householdsRepository, meetingsRepository, summariesRepository, actionItemsRepository });
  const actionItems = makeActionItems({
    householdsRepository,
    summariesRepository,
    actionItemsRepository,
    idGenerator,
    clock,
  });
  const householdInvitesRepository = makeFakeHouseholdInvitesRepository({ householdsRepository, sessionsRepository });
  const householdInvites = makeHouseholdInvites({
    householdsRepository,
    householdInvitesRepository,
    joinCodeGenerator: makeFakeJoinCodeGenerator(),
    idGenerator,
    clock,
  });
  const requestCounter = makeFakeRequestCounter();
  const householdAccessRepository = makeFakeHouseholdAccessRepository({
    householdsRepository,
    householdInvitesRepository,
    topicsRepository,
    deviceTokensRepository,
    sessionsRepository,
  });
  const server = buildServer({
    sessions,
    requestLimits: makeRequestLimits({ requestCounter, clock }),
    ...(options.servesHouseholdInvites === false ? {} : { householdInvites }),
    households: makeHouseholds({
      householdsRepository,
      householdAccessRepository,
      householdInvitesRepository,
      meetingsRepository,
      idGenerator,
      clock,
      dataOwners: [
        ...(options.erasedFirst ?? []),
        ...householdDataOwners({
          topics,
          scheduling,
          summaries,
          actionItems,
          meetings,
          reminders,
          importantDates,
          devices,
          householdInvites,
        }),
        ...(options.erasedLast ?? []),
      ],
      timeZoneFollowers: householdTimeZoneFollowers({ scheduling, importantDates }),
    }),
    topics,
    scheduling,
    meetings,
    summaries,
    actionItems,
    agenda: makeAgenda({
      householdsRepository,
      topicsRepository,
      importantDatesRepository,
      meetingsRepository,
      meetingSchedulesRepository,
      clock,
    }),
    importantDates,
    devices,
  }, {
    callerAddressSource: options.callerAddressSource ?? { kind: "socket" },
    ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }),
  });

  const signIn = async (identityToken: string, provider: IdentityProvider = "apple") => {
    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider, identityToken },
    });
    return { authorization: `Bearer ${SignInResponse.parse(response.json()).sessionToken}` };
  };

  return {
    server,
    signIn,
    clock,
    requestCounter,
    calendars,
    meetingSchedulesRepository,
    meetingsRepository,
    summariesRepository,
    audioStore,
    entitlementProvider,
    householdsRepository,
    householdAccessRepository,
    reminders,
    remindersRepository,
    actionItemsRepository,
    importantDatesRepository,
    topicsRepository,
    deviceTokensRepository,
  };
};

type TestServer = ReturnType<typeof makeTestServer>["server"];

const expectRateLimited = (response: LightMyRequestResponse) => {
  expect(response.statusCode).toBe(429);
  expect(response.json()).toEqual({ error: "rate-limited" });
};

describe("POST /sessions", () => {
  it("issues a session token for a verified identity token", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider: "apple", identityToken: "alex-apple-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(SignInResponse.safeParse(response.json()).success).toBe(true);
  });

  it("returns 401 for an identity token Apple didn't sign", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider: "apple", identityToken: "forged" },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: "invalid-identity-token" });
  });

  it("limits how often one caller can try to sign in", async () => {
    const { server } = makeTestServer();
    const attempt = () =>
      server.inject({
        method: "POST",
        url: "/sessions",
        payload: { provider: "apple", identityToken: "forged" },
      });

    for (let i = 0; i < SIGN_IN_ATTEMPTS_PER_MINUTE; i++) {
      expect((await attempt()).statusCode).toBe(401);
    }
    const limited = await attempt();

    expectRateLimited(limited);
  });

  describe("behind a trusted proxy", () => {
    const attempt = (server: TestServer, from: string, forwardedFor: string) =>
      server.inject({
        method: "POST",
        url: "/sessions",
        remoteAddress: from,
        headers: { "x-forwarded-for": forwardedFor },
        payload: { provider: "apple", identityToken: "forged" },
      });

    it("limits each caller the proxy forwards separately", async () => {
      const { server } = makeTestServer({ callerAddressSource: { kind: "trusted-proxies", proxies: ["10.0.0.0/8"] } });

      for (let i = 0; i < SIGN_IN_ATTEMPTS_PER_MINUTE; i++) {
        await attempt(server, "10.0.0.7", "203.0.113.1");
      }

      expect((await attempt(server, "10.0.0.7", "203.0.113.1")).statusCode).toBe(429);
      expect((await attempt(server, "10.0.0.7", "203.0.113.2")).statusCode).toBe(401);
    });

    it("ignores X-Forwarded-For from a caller that isn't the proxy", async () => {
      const { server } = makeTestServer({ callerAddressSource: { kind: "trusted-proxies", proxies: ["10.0.0.0/8"] } });

      for (let i = 0; i < SIGN_IN_ATTEMPTS_PER_MINUTE; i++) {
        await attempt(server, "198.51.100.9", `203.0.113.${i}`);
      }

      expect((await attempt(server, "198.51.100.9", "203.0.113.99")).statusCode).toBe(429);
    });
  });

  it("returns 400 for a malformed request", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider: "myspace", identityToken: "" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("unexpected failures", () => {
  it("answer 500 with a generic error, revealing nothing about the cause, and log only the error's name", async () => {
    // A spy, because the log line is the handler's only report of the failure and no state holds it.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const sessionsRepository = makeFakeSessionsRepository();
    sessionsRepository.simulateOutage(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
    const { server } = makeTestServer({ sessionsRepository });

    const response = await server.inject({
      method: "GET",
      url: "/household",
      headers: { authorization: "Bearer session-token-1" },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: "internal" });
    expect(logged.mock.calls).toEqual([["Request failed: Error"]]);
    logged.mockRestore();
  });

  it("answer 500 to an adapter's failure that carries a 4xx status of its own, logging only the error's name", async () => {
    // A spy, because the log line is the handler's only report of the failure and no state holds it.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const sessionsRepository = makeFakeSessionsRepository();
    sessionsRepository.simulateOutage(Object.assign(new Error("The specified queue does not exist."), { name: "RestError", statusCode: 404 }));
    const { server } = makeTestServer({ sessionsRepository });

    const response = await server.inject({
      method: "GET",
      url: "/household",
      headers: { authorization: "Bearer session-token-1" },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: "internal" });
    expect(logged.mock.calls).toEqual([["Request failed: RestError"]]);
    logged.mockRestore();
  });

  it("answer a body that isn't JSON with 400 invalid-request", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("request bodies", () => {
  it("are dropped with 408 when they stop arriving before the request timeout", async () => {
    const { server } = makeTestServer({ requestTimeoutMs: 200 });
    await server.ready();
    const connection = openRawConnection(server.server);

    connection.send(stalledJsonRequest("/no-such-route"));

    expect(await connection.closed).toMatch(/^HTTP\/1\.1 408 /);
  });

  it("are refused with 413 before being read when larger than any route takes", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/no-such-route",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ topic: "x".repeat(BODY_LIMIT_BYTES) }),
    });

    expect(response.statusCode).toBe(413);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });

  it("that the client abandons are answered as a client error, logging nothing", async () => {
    // A spy, because the log line is the handler's only report of a failure and no state holds it.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { server } = makeTestServer();
    const answered = new Promise<number>((resolve) => {
      server.addHook("onSend", async (_request, reply, payload) => {
        resolve(reply.statusCode);
        return payload;
      });
    });
    await server.ready();
    const arrived = nextRequestTo(server.server);
    const connection = openRawConnection(server.server);

    connection.send(stalledJsonRequest("/no-such-route"));
    await arrived;
    connection.abandon();

    expect(await answered).toBe(400);
    expect(logged.mock.calls).toEqual([]);
    logged.mockRestore();
  });
});

describe("signed-in routes", () => {
  it("limit callers even when their session token is invalid", async () => {
    const { server } = makeTestServer();
    const attempt = () =>
      server.inject({ method: "GET", url: "/household", headers: { authorization: "Bearer made-up" } });

    for (let i = 0; i < REQUESTS_PER_MINUTE; i++) expect((await attempt()).statusCode).toBe(401);

    expect((await attempt()).statusCode).toBe(429);
  });

  it.each([
    ["no session token", {}],
    ["an unknown session token", { authorization: "Bearer made-up" }],
  ])("return 401 with %s", async (_, headers) => {
    const { server } = makeTestServer();

    const response = await server.inject({ method: "GET", url: "/household", headers });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: "not-signed-in" });
  });
});

describe("GET /health", () => {
  it("answers anyone, telling nothing about the deployment", async () => {
    const response = await makeTestServer().server.inject({ method: "GET", url: "/health" });

    expect([response.statusCode, response.json()]).toEqual([200, { ok: true }]);
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("answers while requests can't be counted, which would refuse any counted request", async () => {
    const { server, requestCounter } = makeTestServer();
    requestCounter.simulateOutage(new Error("no database"));

    expect((await server.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
  });
});

describe("request limits", () => {
  type Limit = {
    readonly name: string;
    readonly countedAs: string;
    readonly allowed: number;
    readonly windowSeconds: number;
    readonly request: InjectOptions;
  };
  const signInTries: Limit = {
    name: "sign-in tries",
    countedAs: "sign-in",
    allowed: 10,
    windowSeconds: 60,
    request: { method: "POST", url: "/sessions", payload: { provider: "apple", identityToken: "forged" } },
  };
  const signedInRequests: Limit = {
    name: "requests to signed-in routes",
    countedAs: "signed-in-routes",
    allowed: 120,
    windowSeconds: 60,
    request: { method: "POST", url: "/topics", payload: {} },
  };
  const requestsToLeave: Limit = {
    ...signedInRequests,
    name: "requests to leave a Household",
    request: { method: "POST", url: "/household/leave" },
  };
  const householdEdits: Limit = {
    name: "Household edits",
    countedAs: "household-edit",
    allowed: 5,
    windowSeconds: 60,
    request: { method: "PATCH", url: "/household", payload: {} },
  };
  const loveLanguagesSet: Limit = {
    ...householdEdits,
    name: "Love languages set",
    request: { method: "PUT", url: `/household/members/${samId}/love-languages`, payload: {} },
  };
  const redeems: Limit = {
    name: "join codes redeemed",
    countedAs: "redeem",
    allowed: 10,
    windowSeconds: 3600,
    request: { method: "POST", url: "/waiting-join", payload: { joinCode: A_CODE_NOBODY_MADE } },
  };
  const perIdentityWithoutABody: readonly Limit[] = [
    { name: "exports", countedAs: "export", allowed: 5, windowSeconds: 60, request: { method: "GET", url: "/household/export" } },
    { name: "Household invites made", countedAs: "household-invite", allowed: 10, windowSeconds: 3600, request: { method: "POST", url: "/household/invite" } },
    { name: "waiting joins withdrawn", countedAs: "waiting-join-withdraw", allowed: 10, windowSeconds: 3600, request: { method: "DELETE", url: "/waiting-join" } },
  ];
  const perIdentity = [householdEdits, redeems, ...perIdentityWithoutABody];
  const every = [signInTries, signedInRequests, requestsToLeave, loveLanguagesSet, ...perIdentity];

  const somebody: Identity = { provider: "apple", subject: "somebody" };
  const somebodyFromGoogle: Identity = { provider: "google", subject: "somebody" };

  const limitedServer = async () => {
    const sessionsRepository = makeFakeSessionsRepository();
    const { server, clock, requestCounter } = makeTestServer({ sessionsRepository });
    const requesting = async (identity: Identity, remoteAddress = "198.51.100.1") => {
      const token = `${identity.provider}-${identity.subject}`;
      await sessionsRepository.save(token, identity);
      return (request: InjectOptions) =>
        server.inject({ ...request, remoteAddress, headers: { authorization: `Bearer ${token}`, ...request.headers } });
    };
    const statusesOf = async (send: (request: InjectOptions) => Promise<LightMyRequestResponse>, { allowed, request }: Limit) => {
      const statuses: number[] = [];
      for (let i = 0; i < allowed; i++) statuses.push((await send(request)).statusCode);
      return statuses;
    };
    return { clock, requestCounter, requesting, statusesOf };
  };

  it.each(every)("allow $allowed $name, then none until $windowSeconds seconds after the first", async (limit) => {
    const { clock, requesting, statusesOf } = await limitedServer();
    const send = await requesting(somebody);
    const windowMs = limit.windowSeconds * 1000;

    expect(await statusesOf(send, limit)).not.toContain(429);
    const refused = await send(limit.request);
    clock.set(new Date(now.getTime() + windowMs - 1));
    const refusedToTheLast = await send(limit.request);
    clock.set(new Date(now.getTime() + windowMs));
    const afterwards = await send(limit.request);

    expectRateLimited(refused);
    expect(refused.headers["retry-after"]).toBe(String(limit.windowSeconds));
    expectRateLimited(refusedToTheLast);
    expect(refusedToTheLast.headers["retry-after"]).toBe("1");
    expect(afterwards.statusCode).not.toBe(429);
  });

  it("are each counted apart", async () => {
    const { requesting, statusesOf } = await limitedServer();
    const send = await requesting(somebody);

    for (const limit of [...perIdentity, signInTries]) expect(await statusesOf(send, limit), limit.name).not.toContain(429);
  });

  it.each([signInTries, signedInRequests, householdEdits, redeems])(
    "count $name, and refuse them, before reading the body",
    async (limit) => {
      const { requesting, statusesOf } = await limitedServer();
      const send = await requesting(somebody);
      const unreadable = { ...limit.request, headers: { "content-type": "application/json" }, payload: "{not json" };

      expect(new Set(await statusesOf(send, { ...limit, request: unreadable }))).toEqual(new Set([400]));
      expectRateLimited(await send(unreadable));
    },
  );

  it.each(perIdentity)("give $name of the same subject from two providers a count each", async (limit) => {
    const { requesting, statusesOf } = await limitedServer();
    const send = await requesting(somebody);
    await statusesOf(send, limit);
    expectRateLimited(await send(limit.request));

    expect((await (await requesting(somebodyFromGoogle))(limit.request)).statusCode).not.toBe(429);
  });

  it("share one address's requests to signed-in routes between everyone behind it", async () => {
    const { requesting, statusesOf } = await limitedServer();
    await statusesOf(await requesting(somebody), signedInRequests);

    expectRateLimited(await (await requesting(somebodyFromGoogle))(signedInRequests.request));
    expect((await (await requesting(somebodyFromGoogle, "198.51.100.2"))(signedInRequests.request)).statusCode).toBe(400);
  });

  it("count the addresses of one IPv6 network as one", async () => {
    const { requesting, statusesOf } = await limitedServer();
    await statusesOf(await requesting(somebody, "2001:db8:0:1::1"), signInTries);

    expectRateLimited(await (await requesting(somebody, "2001:db8:0:1::2"))(signInTries.request));
    expect((await (await requesting(somebody, "2001:db8:0:2::1"))(signInTries.request)).statusCode).toBe(401);
  });

  const SOCKET_ADDRESS = "10.0.0.7";

  const limitedFrom = (callerAddressSource: CallerAddressSource, { allowed, request }: Limit) => {
    const { server } = makeTestServer({ callerAddressSource });
    const statusOf = async (headers: Readonly<Record<string, string>>, remoteAddress = SOCKET_ADDRESS) =>
      (await server.inject({ ...request, remoteAddress, headers })).statusCode;
    const spendBudget = async (headersOf: (attempt: number) => Readonly<Record<string, string>>) => {
      for (let i = 0; i < allowed; i++) expect(await statusOf(headersOf(i))).toBe(401);
    };
    return { statusOf, spendBudget };
  };

  describe.each([signInTries, signedInRequests])("behind a front door that names the caller in a header, for $name", (limit) => {
    const behindFrontDoor = () => limitedFrom({ kind: "header", name: "lovekeep-caller-address" }, limit);

    it("count each caller in the header separately", async () => {
      const { statusOf, spendBudget } = behindFrontDoor();
      await spendBudget(() => ({ "lovekeep-caller-address": "203.0.113.1" }));

      expect(await statusOf({ "lovekeep-caller-address": "203.0.113.1" })).toBe(429);
      expect(await statusOf({ "lovekeep-caller-address": "203.0.113.2" })).toBe(401);
    });

    it("still stop a caller who forges a new X-Forwarded-For each time", async () => {
      const { statusOf, spendBudget } = behindFrontDoor();
      const forging = (i: number) => ({ "lovekeep-caller-address": "203.0.113.1", "x-forwarded-for": `198.51.100.${i}` });
      await spendBudget(forging);

      expect(await statusOf(forging(limit.allowed))).toBe(429);
    });

    it("count one caller once, whether written as IPv4 or as IPv4 inside IPv6", async () => {
      const { statusOf, spendBudget } = behindFrontDoor();
      await spendBudget(() => ({ "lovekeep-caller-address": "203.0.113.1" }));

      expect(await statusOf({ "lovekeep-caller-address": "::ffff:203.0.113.1" })).toBe(429);
    });

    it("count requests with no address in the header under the socket's address", async () => {
      const { statusOf, spendBudget } = behindFrontDoor();
      await spendBudget((i) => (i % 2 === 0 ? {} : { "lovekeep-caller-address": `made-up-${i}` }));

      expect(await statusOf({ "x-forwarded-for": "198.51.100.1" })).toBe(429);
      expect(await statusOf({}, "10.0.0.8")).toBe(401);
    });
  });

  it("still stop a caller who sends a new lovekeep-caller-address each time to a server told to read no header", async () => {
    const { statusOf, spendBudget } = limitedFrom({ kind: "socket" }, signInTries);
    const forging = (i: number) => ({ "lovekeep-caller-address": `203.0.113.${i}` });
    await spendBudget(forging);

    expect(await statusOf(forging(signInTries.allowed))).toBe(429);
  });

  const outageOf = ({ countedAs }: Limit) => (key: string) => key.startsWith(`${countedAs}:`);

  it.each(every)("refuse $name while they can't be counted, logging only the error's name", async (limit) => {
    // A spy, because the log line is the only report of the failure and no state holds it.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { requestCounter, requesting } = await limitedServer();
    const send = await requesting(somebody);
    requestCounter.simulateOutage(new Error("connect ECONNREFUSED 10.0.0.5:5432, counting apple:somebody"), outageOf(limit));

    const refused = await send(limit.request);
    const refusalsLogged = [...logged.mock.calls];
    requestCounter.simulateOutage(undefined);
    const afterwards = await send(limit.request);

    expect([refused.statusCode, refused.json()]).toEqual([500, { error: "internal" }]);
    expect(refusalsLogged).toEqual([["Request refused, its limit can't be counted: Error"]]);
    expect([429, 500]).not.toContain(afterwards.statusCode);
    logged.mockRestore();
  });

  it.each(every)("go on refusing $name over the limit without counting them, until the window resets", async (limit) => {
    const { clock, requestCounter, requesting, statusesOf } = await limitedServer();
    const send = await requesting(somebody);
    await statusesOf(send, limit);
    await send(limit.request);
    requestCounter.simulateOutage(new Error("database unreachable"), outageOf(limit));
    clock.set(new Date(now.getTime() + 20_000));

    const refused = await send(limit.request);
    requestCounter.simulateOutage(undefined);
    clock.set(new Date(now.getTime() + limit.windowSeconds * 1000));
    const afterwards = await send(limit.request);

    expectRateLimited(refused);
    expect(refused.headers["retry-after"]).toBe(String(limit.windowSeconds - 20));
    expect([429, 500]).not.toContain(afterwards.statusCode);
  });
});

const setUp = async (
  server: TestServer,
  headers: { readonly authorization: string },
  payload: object = alexAndSam,
) => {
  const created = await server.inject({ method: "POST", url: "/household", headers, payload });
  return HouseholdView.parse(created.json()).members;
};

const jordanAndRiley = {
  yourName: "Jordan",
  otherMembers: [{ name: "Riley" }],
  language: "en",
  timeZone: "America/New_York",
};

describe("/household", () => {
  it("returns 404 household-not-set-up before setup", async () => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "GET",
      url: "/household",
      headers: await signIn("alex-apple-token"),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it("sets up the Household, then returns it", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");

    const created = await server.inject({
      method: "POST",
      url: "/household",
      headers,
      payload: alexAndSam,
    });
    const loaded = await server.inject({ method: "GET", url: "/household", headers });

    expect(created.statusCode).toBe(201);
    expect(loaded.statusCode).toBe(200);
    const household = HouseholdView.parse(loaded.json());
    expect(household.members).toMatchObject([
      { name: "Alex", linked: true },
      { name: "Sam", email: "sam@example.com", linked: false },
    ]);
    expect(household.timeZone).toBe("America/New_York");
    expect(created.json()).toEqual(loaded.json());
  });

  it.each([
    "America/Argentina/Buenos_Aires",
    "Asia/Ho_Chi_Minh",
    "America/Indiana/Indianapolis",
    "America/Kentucky/Louisville",
  ])("keeps the zone %s as the phone spelled it", async (timeZone) => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");

    await server.inject({ method: "POST", url: "/household", headers, payload: { ...alexAndSam, timeZone } });
    const loaded = await server.inject({ method: "GET", url: "/household", headers });

    expect(HouseholdView.parse(loaded.json()).timeZone).toBe(timeZone);
  });

  it.each([
    ["no time zone", undefined],
    ["an offset for a time zone", "-05:00"],
  ])("returns 400 for a setup with %s", async (_, timeZone) => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/household",
      headers: await signIn("alex-apple-token"),
      payload: { ...alexAndSam, timeZone },
    });

    expect(response.statusCode).toBe(400);
  });

  it("sets up a Household of three, with its Members in order", async () => {
    const { server, signIn } = makeTestServer();

    const created = await server.inject({
      method: "POST",
      url: "/household",
      headers: await signIn("alex-apple-token"),
      payload: { ...alexAndSam, otherMembers: [{ name: "Sam" }, { name: "Robin" }] },
    });

    expect(created.statusCode).toBe(201);
    expect(HouseholdView.parse(created.json()).members).toMatchObject([
      { name: "Alex", you: true },
      { name: "Sam", you: false },
      { name: "Robin", you: false },
    ]);
  });

  it("returns 409 when the Household is already set up", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await server.inject({ method: "POST", url: "/household", headers, payload: alexAndSam });

    const response = await server.inject({
      method: "POST",
      url: "/household",
      headers,
      payload: alexAndSam,
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "household-already-set-up" });
  });

  it.each([
    ["a blank name", { ...alexAndSam, otherMembers: [{ name: "  " }] }],
    ["an invalid partner email", { ...alexAndSam, otherMembers: [{ name: "Sam", email: "sam at example" }] }],
    ["no other Member", { ...alexAndSam, otherMembers: [] }],
    ["an unsupported language", { ...alexAndSam, language: "xx" }],
  ])("returns 400 for setup with %s", async (_, payload) => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/household",
      headers: await signIn("alex-apple-token"),
      payload,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });

  it("edits names and the partner email", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    const [alex, sam] = await setUp(server, headers);

    const response = await server.inject({
      method: "PATCH",
      url: "/household",
      headers,
      payload: {
        members: [
          { id: alex?.id, name: "Alexandra" },
          { id: sam?.id, email: "samuel@example.com" },
        ],
      },
    });

    expect(response.statusCode).toBe(200);
    expect(HouseholdView.parse(response.json()).members).toMatchObject([
      { name: "Alexandra" },
      { name: "Sam", email: "samuel@example.com" },
    ]);
  });

  it("returns 422 for an edit to a Member outside the Household, changing nothing", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, alex);
    const [, riley] = await setUp(server, jordan, jordanAndRiley);

    const response = await server.inject({
      method: "PATCH",
      url: "/household",
      headers: alex,
      payload: { members: [{ id: riley?.id, name: "Morgan" }] },
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({ error: "member-not-in-household" });
    const jordanSees = await server.inject({ method: "GET", url: "/household", headers: jordan });
    expect(HouseholdView.parse(jordanSees.json()).members[1]).toMatchObject({ name: "Riley" });
  });

  it("returns 403 for an edit to another linked Member's email, changing nothing", async () => {
    const alexAndJordan = {
      id: HouseholdId.parse("6e7f8a9b-0c1d-4e2f-8a3b-4c5d6e7f8a9b"),
      language: "en",
      timeZone: "America/New_York",
      members: [
        {
          id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
          name: "Alex",
          identity: { provider: "apple", subject: "apple-alex" },
        },
        {
          id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"),
          name: "Jordan",
          email: "jordan@example.com",
          identity: { provider: "apple", subject: "apple-jordan" },
        },
      ],
    } as const;
    const { server, signIn } = makeTestServer({
      householdsRepository: makeFakeHouseholdsRepository([alexAndJordan]),
    });
    const [, jordan] = alexAndJordan.members;

    const response = await server.inject({
      method: "PATCH",
      url: "/household",
      headers: await signIn("alex-apple-token"),
      payload: { members: [{ id: jordan.id, email: "alex-now@example.com" }] },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: "email-owned-by-member" });
    const jordanSees = await server.inject({
      method: "GET",
      url: "/household",
      headers: await signIn("jordan-apple-token"),
    });
    expect(HouseholdView.parse(jordanSees.json()).members[1]).toMatchObject({
      email: "jordan@example.com",
    });
  });

  describe("PUT /household/members/:id/love-languages", () => {
    const putLoveLanguages = (server: TestServer, headers: Headers, memberId: string | undefined, payload: object) =>
      server.inject({ method: "PUT", url: `/household/members/${memberId}/love-languages`, headers, payload });
    const loveLanguagesSeenBy = async (server: TestServer, headers: Headers) => {
      const { members } = HouseholdView.parse((await server.inject({ method: "GET", url: "/household", headers })).json());
      return members.map(({ loveLanguages }) => loveLanguages);
    };
    const linkedAlexAndSam = async () => {
      const sessionsRepository = makeFakeSessionsRepository();
      const { server } = makeTestServer({ sessionsRepository, householdsRepository: makeFakeHouseholdsRepository([alexAndSamLinked]) });
      await sessionsRepository.save("alexs-phone", alexIdentity);
      await sessionsRepository.save("sams-phone", samIdentity);
      return { server, alex: { authorization: "Bearer alexs-phone" }, sam: { authorization: "Bearer sams-phone" } };
    };

    it("sets the caller's own, in order, for their partner to see, and an empty list clears them", async () => {
      const { server, alex, sam } = await linkedAlexAndSam();

      const set = await putLoveLanguages(server, sam, samId, { loveLanguages: ["quality-time", "acts-of-service"] });

      expect(set.statusCode).toBe(200);
      expect(HouseholdView.parse(set.json()).members[1]).toMatchObject({ you: true, loveLanguages: ["quality-time", "acts-of-service"] });
      expect(await loveLanguagesSeenBy(server, alex)).toEqual([[], ["quality-time", "acts-of-service"]]);
      expect((await putLoveLanguages(server, sam, samId, { loveLanguages: [] })).statusCode).toBe(200);
      expect(await loveLanguagesSeenBy(server, alex)).toEqual([[], []]);
    });

    it("sets those of a Member with no account yet, and exports them", async () => {
      const { server, signIn } = makeTestServer();
      const alex = await signIn("alex-apple-token");
      const [, partner] = await setUp(server, alex);

      expect((await putLoveLanguages(server, alex, partner?.id, { loveLanguages: ["receiving-gifts"] })).statusCode).toBe(200);

      const exported = await server.inject({ method: "GET", url: "/household/export", headers: alex });
      expect(HouseholdExport.parse(exported.json()).household.members).toMatchObject([
        { name: "Alex", loveLanguages: [] },
        { name: "Sam", loveLanguages: ["receiving-gifts"] },
      ]);
    });

    it("returns 403 for another linked Member's, changing nothing", async () => {
      const { server, alex } = await linkedAlexAndSam();

      const response = await putLoveLanguages(server, alex, samId, { loveLanguages: ["quality-time"] });

      expect([response.statusCode, response.json()]).toEqual([403, { error: "love-languages-owned-by-member" }]);
      expect(await loveLanguagesSeenBy(server, alex)).toEqual([[], []]);
    });

    it("returns 422 for a Member of another Household, linked or not, changing nothing", async () => {
      const { server, signIn } = makeTestServer();
      const alex = await signIn("alex-apple-token");
      const jordan = await signIn("jordan-apple-token");
      await setUp(server, alex);

      for (const member of await setUp(server, jordan, jordanAndRiley)) {
        const response = await putLoveLanguages(server, alex, member.id, { loveLanguages: ["quality-time"] });
        expect([response.statusCode, response.json()]).toEqual([422, { error: "member-not-in-household" }]);
      }
      expect(await loveLanguagesSeenBy(server, jordan)).toEqual([[], []]);
    });

    it("returns 409 when the Member joins while the request is under way", async () => {
      const householdsRepository = makeFakeHouseholdsRepository([alexAndSamFixture]);
      const { server, signIn } = makeTestServer({ householdsRepository });
      const alex = await signIn("alex-apple-token");
      householdsRepository.simulateChangeAfterNextLoad(() => householdsRepository.linkIdentity(alexAndSamFixture.id, samId, samIdentity));

      const response = await putLoveLanguages(server, alex, samId, { loveLanguages: ["quality-time"] });

      expect([response.statusCode, response.json()]).toEqual([409, { error: "household-changed" }]);
      expect(await loveLanguagesSeenBy(server, alex)).toEqual([[], []]);
    });

    it("returns 401 to anyone signed out, and 404 before setup", async () => {
      const { server, signIn } = makeTestServer();
      const signedOut = await putLoveLanguages(server, { authorization: "" }, samId, { loveLanguages: [] });
      const beforeSetup = await putLoveLanguages(server, await signIn("alex-apple-token"), samId, { loveLanguages: [] });

      expect(signedOut.statusCode).toBe(401);
      expect([beforeSetup.statusCode, beforeSetup.json()]).toEqual([404, { error: "household-not-set-up" }]);
    });

    it.each([
      ["three", samId, { loveLanguages: ["quality-time", "acts-of-service", "physical-touch"] }],
      ["the same one twice", samId, { loveLanguages: ["quality-time", "quality-time"] }],
      ["one Lovekeep doesn't know", samId, { loveLanguages: ["cooking"] }],
      ["no list", samId, {}],
      ["a Member id that isn't one", "sam", { loveLanguages: [] }],
    ])("returns 400 for %s", async (_, memberId, payload) => {
      const { server, sam } = await linkedAlexAndSam();

      const response = await putLoveLanguages(server, sam, memberId, payload);

      expect([response.statusCode, response.json()]).toEqual([400, { error: "invalid-request" }]);
    });
  });

  it("returns 400 for an edit that changes one Member twice", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    const [alex] = await setUp(server, headers);

    const response = await server.inject({
      method: "PATCH",
      url: "/household",
      headers,
      payload: { members: [{ id: alex?.id, name: "Al" }, { id: alex?.id, name: "Alexandra" }] },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });

  it("only ever shows and edits the signed-in Member's own Household", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, alex);
    const [, riley] = await setUp(server, jordan, jordanAndRiley);

    await server.inject({
      method: "PATCH",
      url: "/household",
      headers: jordan,
      payload: { members: [{ id: riley?.id, name: "Morgan", email: "morgan@example.com" }] },
    });

    const alexSees = await server.inject({ method: "GET", url: "/household", headers: alex });
    const jordanSees = await server.inject({ method: "GET", url: "/household", headers: jordan });
    expect(HouseholdView.parse(alexSees.json()).members).toMatchObject([
      { name: "Alex", you: true },
      { name: "Sam", email: "sam@example.com", you: false },
    ]);
    expect(HouseholdView.parse(jordanSees.json()).members).toMatchObject([
      { name: "Jordan", you: true },
      { name: "Morgan", email: "morgan@example.com", you: false },
    ]);
  });

  it("returns the same Household when the same Google account signs in again", async () => {
    const { server, signIn } = makeTestServer();
    const firstSignIn = await signIn("alex-google-token", "google");
    const [alex] = await setUp(server, firstSignIn);

    const later = await server.inject({
      method: "GET",
      url: "/household",
      headers: await signIn("alex-google-token-later", "google"),
    });

    expect(later.statusCode).toBe(200);
    expect(HouseholdView.parse(later.json()).members).toMatchObject([
      { id: alex?.id, name: "Alex", you: true },
      { name: "Sam", email: "sam@example.com", you: false },
    ]);
  });

  it("keeps a Google account apart from an Apple ID with the same subject", async () => {
    const { server, signIn } = makeTestServer();
    await setUp(server, await signIn("alex-apple-token"));

    const response = await server.inject({
      method: "GET",
      url: "/household",
      headers: await signIn("lookalike-google-token", "google"),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it("refuses an Apple token presented as Google's", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider: "google", identityToken: "alex-apple-token" },
    });

    expect(response.statusCode).toBe(401);
  });

  it.each([
    ["the skeleton's open lookup by Couple id", "/couples/6f1c1e2a-8a43-4c1a-9d6e-0b7e8f6d2c11"],
    ["the Couple path from before the rename", "/couple"],
  ])("no longer serves %s", async (_, url) => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "GET",
      url,
      headers: await signIn("alex-apple-token"),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).not.toHaveProperty("members");
  });

  describe("DELETE", () => {
    it("deletes the Household, after which the old session reaches nothing", async () => {
      const { server, signIn } = makeTestServer();
      const headers = await signIn("alex-apple-token");
      await setUp(server, headers);

      const deleted = await server.inject({ method: "DELETE", url: "/household", headers });

      expect(deleted.statusCode).toBe(204);
      expect(deleted.body).toBe("");
      for (const [method, url] of [
        ["GET", "/household"],
        ["GET", "/household/export"],
        ["DELETE", "/household"],
      ] as const) {
        const after = await server.inject({ method, url, headers });
        expect(after.statusCode).toBe(401);
        expect(after.json()).toEqual({ error: "not-signed-in" });
      }
    });

    it("deletes the Household's Topics, so a new Household starts with an empty inbox", async () => {
      const { server, signIn } = makeTestServer();
      const before = await signIn("alex-apple-token");
      await setUp(server, before);
      await addTopic(server, before, { text: "Plan a weekend away", private: false });
      await addTopic(server, before, { text: "Feeling stretched at work", private: true });

      await server.inject({ method: "DELETE", url: "/household", headers: before });

      const headers = await signIn("alex-apple-token");
      await setUp(server, headers);
      const inbox = await server.inject({ method: "GET", url: "/topics", headers });
      expect(inbox.json()).toEqual({ topics: [] });
    });

    it("lets the person sign in again and start a new Household from scratch", async () => {
      const { server, signIn } = makeTestServer();
      await setUp(server, await signIn("alex-apple-token"));
      await server.inject({
        method: "DELETE",
        url: "/household",
        headers: await signIn("alex-apple-token"),
      });

      const headers = await signIn("alex-apple-token");
      const loaded = await server.inject({ method: "GET", url: "/household", headers });

      expect(loaded.statusCode).toBe(404);
      expect(loaded.json()).toEqual({ error: "household-not-set-up" });
    });

    it("leaves another Household and its sessions alone", async () => {
      const { server, signIn } = makeTestServer();
      const alex = await signIn("alex-apple-token");
      const jordan = await signIn("jordan-apple-token");
      await setUp(server, alex);
      await setUp(server, jordan, jordanAndRiley);

      await server.inject({ method: "DELETE", url: "/household", headers: alex });

      const jordanSees = await server.inject({ method: "GET", url: "/household", headers: jordan });
      expect(jordanSees.statusCode).toBe(200);
      expect(HouseholdView.parse(jordanSees.json()).members).toMatchObject([
        { name: "Jordan" },
        { name: "Riley" },
      ]);
    });

    it("returns 404 household-not-set-up before setup", async () => {
      const { server, signIn } = makeTestServer();

      const response = await server.inject({
        method: "DELETE",
        url: "/household",
        headers: await signIn("alex-apple-token"),
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: "household-not-set-up" });
    });
  });

  describe("GET /household/export", () => {
    it("returns everything Lovekeep holds for the caller's Household, and no one else's", async () => {
      const { server, signIn } = makeTestServer();
      const alex = await signIn("alex-apple-token");
      const [you, partner] = await setUp(server, alex);
      await setUp(server, await signIn("jordan-apple-token"), jordanAndRiley);

      const response = await server.inject({ method: "GET", url: "/household/export", headers: alex });

      expect(response.statusCode).toBe(200);
      expect(HouseholdExport.parse(response.json())).toEqual({
        exportedAt: now.toISOString(),
        household: {
          id: expect.any(String),
          language: "en",
          timeZone: "America/New_York",
          members: [
            { id: you?.id, name: "Alex", loveLanguages: [], linked: true },
            { id: partner?.id, name: "Sam", email: "sam@example.com", loveLanguages: [], linked: false },
          ],
        },
        sections: { actionItems: { addedByHand: [], done: [], chosenOwners: [] }, reminders: [], topics: [], meetingSchedule: null, summaries: [], meetings: [], importantDates: [], devices: [] },
      });
    });

    it("holds the caller's Topics in their section", async () => {
      const { server, signIn } = makeTestServer();
      const alex = await signIn("alex-apple-token");
      const [you] = await setUp(server, alex);
      await addTopic(server, alex, { text: "Plan a weekend away", private: false });
      await addTopic(server, alex, { text: "Feeling stretched at work", private: true });
      const jordan = await signIn("jordan-apple-token");
      await setUp(server, jordan, jordanAndRiley);
      await addTopic(server, jordan, { text: "Holiday plans", private: false });

      const response = await server.inject({ method: "GET", url: "/household/export", headers: alex });

      const addedAt = now.toISOString();
      expect(HouseholdExport.parse(response.json()).sections["topics"]).toEqual([
        { id: expect.any(String), text: "Plan a weekend away", private: false, author: you?.id, addedAt },
        { id: expect.any(String), text: "Feeling stretched at work", private: true, author: you?.id, addedAt },
      ]);
    });

    it("limits how often one person can export, leaving their other requests and other people alone", async () => {
      const { server, signIn } = makeTestServer();
      const alex = await signIn("alex-apple-token");
      const jordan = await signIn("jordan-apple-token");
      await setUp(server, alex);
      await setUp(server, jordan, jordanAndRiley);
      const exportAs = (headers: { readonly authorization: string }) =>
        server.inject({ method: "GET", url: "/household/export", headers });

      for (let i = 0; i < EXPORTS_PER_MINUTE; i++) expect((await exportAs(alex)).statusCode).toBe(200);
      const limited = await exportAs(alex);

      expectRateLimited(limited);
      const loaded = await server.inject({ method: "GET", url: "/household", headers: alex });
      expect(loaded.statusCode).toBe(200);
      expect((await exportAs(jordan)).statusCode).toBe(200);
    });

    it("returns 404 household-not-set-up before setup", async () => {
      const { server, signIn } = makeTestServer();

      const response = await server.inject({
        method: "GET",
        url: "/household/export",
        headers: await signIn("alex-apple-token"),
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: "household-not-set-up" });
    });
  });
});

describe("/household/invite", () => {
  const requestHouseholdInvite = (
    server: TestServer,
    method: "POST" | "GET" | "DELETE",
    headers: { readonly authorization: string },
  ) => server.inject({ method, url: "/household/invite", headers });

  it("gives a Household's Member a join code, shows that the invite is live, and cancels it", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    await setUp(server, alex);

    const created = await requestHouseholdInvite(server, "POST", alex);
    expect(created.statusCode).toBe(201);
    expect(NewHouseholdInvite.parse(created.json())).toEqual({ joinCode: "11111-11111", expiresAt: A_WEEK_FROM_NOW });

    const live = await requestHouseholdInvite(server, "GET", alex);
    expect(live.statusCode).toBe(200);
    expect(live.json()).toEqual({ expiresAt: A_WEEK_FROM_NOW });

    const cancelled = await requestHouseholdInvite(server, "DELETE", alex);
    expect(cancelled.statusCode).toBe(204);
    expect(cancelled.body).toBe("");
    for (const method of ["GET", "DELETE"] as const) {
      const after = await requestHouseholdInvite(server, method, alex);
      expect(after.statusCode).toBe(404);
      expect(after.json()).toEqual({ error: "no-household-invite" });
    }
  });

  it("reaches only the caller's own Household", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, alex);
    await setUp(server, jordan, jordanAndRiley);
    await requestHouseholdInvite(server, "POST", alex);

    expect((await requestHouseholdInvite(server, "GET", jordan)).json()).toEqual({ error: "no-household-invite" });
    expect((await requestHouseholdInvite(server, "DELETE", jordan)).json()).toEqual({ error: "no-household-invite" });
    expect(HouseholdInviteView.safeParse((await requestHouseholdInvite(server, "GET", alex)).json()).success).toBe(true);
  });

  it.each(["POST", "GET", "DELETE"] as const)("returns 404 household-not-set-up for %s before setup", async (method) => {
    const { server, signIn } = makeTestServer();

    const response = await requestHouseholdInvite(server, method, await signIn("alex-apple-token"));

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it("returns 409 when there isn't exactly one Member to invite", async () => {
    const { server, signIn, householdsRepository } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    const [, sam] = await setUp(server, alex);
    await setUp(server, jordan, { ...jordanAndRiley, otherMembers: [{ name: "Riley" }, { name: "Robin" }] });
    const household = await householdsRepository.findByIdentity({ provider: "apple", subject: "apple-alex" });
    if (!household || !sam) throw new Error("Alex and Sam weren't set up");
    householdsRepository.linkIdentity(household.id, sam.id, { provider: "google", subject: "google-sam" });

    const everyoneLinked = await requestHouseholdInvite(server, "POST", alex);
    const severalUnlinked = await requestHouseholdInvite(server, "POST", jordan);

    expect([everyoneLinked.statusCode, everyoneLinked.json()]).toEqual([409, { error: "every-member-linked" }]);
    expect([severalUnlinked.statusCode, severalUnlinked.json()]).toEqual([409, { error: "several-members-unlinked" }]);
  });

  it("limits how many codes one person can make in an hour, leaving seeing and cancelling the invite alone", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, alex);
    await setUp(server, jordan, jordanAndRiley);

    for (let i = 0; i < HOUSEHOLD_INVITES_PER_HOUR; i++) {
      expect((await requestHouseholdInvite(server, "POST", alex)).statusCode).toBe(201);
    }
    const limited = await requestHouseholdInvite(server, "POST", alex);

    expectRateLimited(limited);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(A_MINUTE_IN_SECONDS);
    expect((await requestHouseholdInvite(server, "POST", jordan)).statusCode).toBe(201);
    expect((await requestHouseholdInvite(server, "GET", alex)).statusCode).toBe(200);
    expect((await requestHouseholdInvite(server, "DELETE", alex)).statusCode).toBe(204);
  });

  it("isn't served by a composition root that wires no Household invites", async () => {
    const { server, signIn } = makeTestServer({ servesHouseholdInvites: false });
    const alex = await signIn("alex-apple-token");
    await setUp(server, alex);

    expect((await requestHouseholdInvite(server, "POST", alex)).statusCode).toBe(404);
  });
});

describe("a waiting join", () => {
  const samsIdentityToken = "alex-google-token";

  const madeCode = async (server: TestServer, headers: Headers) =>
    NewHouseholdInvite.parse((await server.inject({ method: "POST", url: "/household/invite", headers })).json()).joinCode;
  const redeem = (server: TestServer, headers: Headers, joinCode: string) =>
    server.inject({ method: "POST", url: "/waiting-join", headers, payload: { joinCode } });
  const progressOf = async (server: TestServer, headers: Headers) =>
    (await server.inject({ method: "GET", url: "/waiting-join", headers })).json();
  const withdraw = (server: TestServer, headers: Headers) =>
    server.inject({ method: "DELETE", url: "/waiting-join", headers });

  const alexInvitesSam = async (options: Parameters<typeof makeTestServer>[0] = {}) => {
    const test = makeTestServer(options);
    const alex = await test.signIn("alex-apple-token");
    const sam = await test.signIn(samsIdentityToken, "google");
    await setUp(test.server, alex);
    return { ...test, alex, sam, joinCode: await madeCode(test.server, alex) };
  };

  it("tells the joiner only that they're waiting, and leaves them without a Household", async () => {
    const { server, sam, joinCode } = await alexInvitesSam();
    expect(await progressOf(server, sam)).toEqual({ status: "not-waiting" });

    const redeemed = await redeem(server, sam, joinCode.toLowerCase());

    expect(redeemed.statusCode).toBe(201);
    expect(redeemed.json()).toEqual({ status: "waiting" });
    expect(await progressOf(server, sam)).toEqual({ status: "waiting" });
    expect((await server.inject({ method: "GET", url: "/household", headers: sam })).statusCode).toBe(404);
  });

  it("shows the inviter that a join is waiting and since when, and nothing about who", async () => {
    const { server, alex, sam, joinCode } = await alexInvitesSam();

    await redeem(server, sam, joinCode);

    const shown = await server.inject({ method: "GET", url: "/household/invite", headers: alex });
    expect(shown.json()).toEqual({
      expiresAt: A_WEEK_FROM_NOW,
      waitingJoin: { id: expect.any(String), redeemedAt: now.toISOString() },
    });
  });

  it("shows someone who has a Household that Household", async () => {
    const { server, alex } = await alexInvitesSam();
    const household = (await server.inject({ method: "GET", url: "/household", headers: alex })).json();

    expect(await progressOf(server, alex)).toEqual({ status: "has-household", household });
  });

  it("lets the joiner withdraw, after which nothing is waiting", async () => {
    const { server, sam, joinCode } = await alexInvitesSam();
    await redeem(server, sam, joinCode);

    const withdrawn = await withdraw(server, sam);
    const again = await withdraw(server, sam);

    expect([withdrawn.statusCode, withdrawn.body]).toEqual([204, ""]);
    expect(await progressOf(server, sam)).toEqual({ status: "not-waiting" });
    expect([again.statusCode, again.json()]).toEqual([404, { error: "no-waiting-join" }]);
  });

  it("names why a code can't be used", async () => {
    const { server, signIn, alex, sam, joinCode } = await alexInvitesSam();
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, jordan, jordanAndRiley);
    const jordansCode = await madeCode(server, jordan);
    const refusal = async (headers: Headers, code: string) => {
      const response = await redeem(server, headers, code);
      return [response.statusCode, response.json()];
    };

    expect(await refusal(sam, A_CODE_NOBODY_MADE)).toEqual([422, { error: "join-code-not-valid" }]);
    expect(await refusal(sam, "not a code")).toEqual([422, { error: "join-code-not-valid" }]);
    expect(await refusal(alex, joinCode)).toEqual([409, { error: "already-in-this-household" }]);
    expect(await refusal(alex, jordansCode)).toEqual([409, { error: "household-already-set-up" }]);
    await redeem(server, sam, joinCode);
    expect(await refusal(sam, jordansCode)).toEqual([409, { error: "already-waiting-to-join" }]);
  });

  it("answers any other code the same while someone waits, live or not, and their own code still works", async () => {
    const { server, signIn, sam, joinCode } = await alexInvitesSam();
    const jordan = await signIn("jordan-apple-token");
    const stranger = await signIn("lookalike-google-token", "google");
    await setUp(server, jordan, jordanAndRiley);
    const jordansCode = await madeCode(server, jordan);
    await redeem(server, sam, joinCode);
    const answerTo = async (code: string) => {
      const response = await redeem(server, sam, code);
      return [response.statusCode, response.json()];
    };

    const toALiveCode = await answerTo(jordansCode);
    await redeem(server, stranger, jordansCode);

    expect(toALiveCode).toEqual([409, { error: "already-waiting-to-join" }]);
    expect(await answerTo(jordansCode)).toEqual(toALiveCode);
    expect(await answerTo(A_CODE_NOBODY_MADE)).toEqual(toALiveCode);
    expect((await redeem(server, sam, joinCode)).statusCode).toBe(201);
  });

  it("logs one line for each code that doesn't work, whoever sent it, naming neither the code nor the person", async () => {
    // A spy, because the log lines are what an alarm counts and no state holds them.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { server, signIn, sam, joinCode } = await alexInvitesSam();
    const stranger = await signIn("lookalike-google-token", "google");

    await redeem(server, sam, A_CODE_NOBODY_MADE);
    await redeem(server, stranger, "not a code");
    await redeem(server, sam, joinCode);
    await redeem(server, sam, A_CODE_NOBODY_MADE);

    const aRefusal = ["Join code refused: join-code-not-valid"];
    expect(logged.mock.calls).toEqual([aRefusal, aRefusal]);
    logged.mockRestore();
  });

  it.each([
    ["no code", {}],
    ["a code that isn't text", { joinCode: 1111111111 }],
    ["far more text than a code", { joinCode: "1".repeat(65) }],
  ])("returns 400 for %s", async (_, payload) => {
    const { server, sam } = await alexInvitesSam();

    const response = await server.inject({ method: "POST", url: "/waiting-join", headers: sam, payload });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });

  it("limits one person's redeems in an hour, counting the ones that work, fail or can't be read", async () => {
    const { server, signIn, sam, joinCode } = await alexInvitesSam();
    const onAnotherPhone = await signIn(samsIdentityToken, "google");
    const stranger = await signIn("lookalike-google-token", "google");
    expect((await redeem(server, sam, joinCode)).statusCode).toBe(201);
    expect((await server.inject({ method: "POST", url: "/waiting-join", headers: sam, payload: {} })).statusCode).toBe(400);
    const alreadySent = 2;
    for (let i = alreadySent; i < REDEEMS_PER_HOUR; i++) {
      expect((await redeem(server, sam, A_CODE_NOBODY_MADE)).statusCode).toBe(409);
    }

    const limited = await redeem(server, onAnotherPhone, joinCode);

    expectRateLimited(limited);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(A_MINUTE_IN_SECONDS);
    expect((await redeem(server, stranger, A_CODE_NOBODY_MADE)).statusCode).toBe(422);
    expect((await withdraw(server, sam)).statusCode).toBe(204);
  });

  const samIsWaiting = async (options: Parameters<typeof makeTestServer>[0] = {}) => {
    const test = await alexInvitesSam(options);
    await redeem(test.server, test.sam, test.joinCode);
    const shown = await test.server.inject({ method: "GET", url: "/household/invite", headers: test.alex });
    const { waitingJoin } = HouseholdInviteView.parse(shown.json());
    if (!waitingJoin) throw new Error("Sam isn't waiting");
    return { ...test, waitingJoinId: waitingJoin.id };
  };
  const notAWaitingJoinId = "sam";
  const answer = (server: TestServer, headers: Headers, id: string, action: "confirm" | "decline") =>
    server.inject({ method: "POST", url: `/household/invite/waiting-join/${id}/${action}`, headers });

  it("puts the joiner in the inviter's Household once confirmed", async () => {
    const { server, alex, sam, waitingJoinId } = await samIsWaiting();

    const confirmed = await answer(server, alex, waitingJoinId, "confirm");

    expect([confirmed.statusCode, confirmed.body]).toEqual([204, ""]);
    const joined = HouseholdView.parse((await server.inject({ method: "GET", url: "/household", headers: sam })).json());
    expect(joined.members).toMatchObject([{ name: "Alex", you: false }, { name: "Sam", linked: true, you: true }]);
    expect(await progressOf(server, sam)).toEqual({ status: "has-household", household: joined });
  });

  it("ends, with its code, once declined", async () => {
    const { server, alex, sam, joinCode, waitingJoinId } = await samIsWaiting();

    const declined = await answer(server, alex, waitingJoinId, "decline");

    expect([declined.statusCode, declined.body]).toEqual([204, ""]);
    expect(await progressOf(server, sam)).toEqual({ status: "not-waiting" });
    expect((await redeem(server, sam, joinCode)).statusCode).toBe(422);
  });

  it.each(["confirm", "decline"] as const)("takes a %s only from the inviter, for the join that is waiting", async (action) => {
    const { server, signIn, alex, sam, waitingJoinId } = await samIsWaiting();
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, jordan, jordanAndRiley);
    const refusal = async (headers: Headers, id: string) => {
      const response = await answer(server, headers, id, action);
      return [response.statusCode, response.json()];
    };

    expect(await refusal(sam, waitingJoinId)).toEqual([404, { error: "household-not-set-up" }]);
    expect(await refusal(jordan, waitingJoinId)).toEqual([404, { error: "no-waiting-join" }]);
    expect(await refusal(alex, randomUUID())).toEqual([404, { error: "no-waiting-join" }]);
    expect(await refusal(alex, notAWaitingJoinId)).toEqual([400, { error: "invalid-request" }]);
    expect(await progressOf(server, sam)).toEqual({ status: "waiting" });
  });

  describe("of someone who deletes their account", () => {
    const deleteAccount = (server: TestServer, headers: Headers) =>
      server.inject({ method: "DELETE", url: "/household", headers });
    const expectNobodyToConfirm = async ({ server, alex, waitingJoinId }: Awaited<ReturnType<typeof samIsWaiting>>) => {
      const confirmed = await answer(server, alex, waitingJoinId, "confirm");
      expect([confirmed.statusCode, confirmed.json()]).toEqual([404, { error: "no-waiting-join" }]);
      const shown = await server.inject({ method: "GET", url: "/household/invite", headers: alex });
      expect(HouseholdInviteView.parse(shown.json()).waitingJoin).toBeUndefined();
    };

    it("is withdrawn when they have no Household", async () => {
      const test = await samIsWaiting();

      expect((await deleteAccount(test.server, test.sam)).json()).toEqual({ error: "household-not-set-up" });

      await expectNobodyToConfirm(test);
    });

    it("is withdrawn when they set up their own Household while waiting, and stays so if they sign in again", async () => {
      const test = await samIsWaiting();
      await setUp(test.server, test.sam, jordanAndRiley);

      expect((await deleteAccount(test.server, test.sam)).statusCode).toBe(204);

      await expectNobodyToConfirm(test);
      const samAgain = await test.signIn(samsIdentityToken, "google");
      expect(await progressOf(test.server, samAgain)).toEqual({ status: "not-waiting" });
    });

    it("isn't made by a redeem whose code arrives after the deletion", async () => {
      const { server, alex, sam, joinCode } = await alexInvitesSam();
      const codeArrivingAfterTheDeletion = Readable.from(
        (async function* () {
          expect((await deleteAccount(server, sam)).statusCode).toBe(404);
          yield JSON.stringify({ joinCode });
        })(),
        { objectMode: false },
      );

      const redeemed = await server.inject({
        method: "POST",
        url: "/waiting-join",
        headers: { ...sam, "content-type": "application/json" },
        payload: codeArrivingAfterTheDeletion,
      });

      expect([redeemed.statusCode, redeemed.json()]).toEqual([401, { error: "not-signed-in" }]);
      const shown = await server.inject({ method: "GET", url: "/household/invite", headers: alex });
      expect(HouseholdInviteView.parse(shown.json()).waitingJoin).toBeUndefined();
    });

    it("isn't left behind by a redeem that can't look their session up again", async () => {
      // A spy, because the 500 is logged to the console and would clutter the test output.
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const sessionsRepository = makeFakeSessionsRepository();
      const { server, alex, sam, joinCode } = await alexInvitesSam({ sessionsRepository });
      const codeArrivingAsSessionsFail = Readable.from(
        (async function* () {
          sessionsRepository.simulateOutage(new Error("database unreachable"));
          yield JSON.stringify({ joinCode });
        })(),
        { objectMode: false },
      );

      const redeemed = await server.inject({
        method: "POST",
        url: "/waiting-join",
        headers: { ...sam, "content-type": "application/json" },
        payload: codeArrivingAsSessionsFail,
      });
      logged.mockRestore();
      sessionsRepository.simulateOutage(undefined);

      expect(redeemed.statusCode).toBe(500);
      const shown = await server.inject({ method: "GET", url: "/household/invite", headers: alex });
      expect(HouseholdInviteView.parse(shown.json()).waitingJoin).toBeUndefined();
    });

    const whoIsLinked = async ({ server, alex }: Awaited<ReturnType<typeof alexInvitesSam>>) =>
      HouseholdView.parse((await server.inject({ method: "GET", url: "/household", headers: alex })).json()).members.map(
        ({ name, linked }) => [name, linked],
      );
    const afterNextLookupOrDeletion = () => {
      const householdsRepository = makeFakeHouseholdsRepository();
      const hooks = { afterLookup: async () => {}, afterDeletion: async () => {} };
      const once = async (hook: keyof typeof hooks) => {
        const run = hooks[hook];
        hooks[hook] = async () => {};
        await run();
      };
      return {
        hooks,
        householdsRepository: {
          ...householdsRepository,
          findByIdentity: async (identity: Identity) => {
            const found = await householdsRepository.findByIdentity(identity);
            await once("afterLookup");
            return found;
          },
          deleteHousehold: async (householdId: HouseholdId) => {
            await householdsRepository.deleteHousehold(householdId);
            await once("afterDeletion");
          },
        },
      };
    };

    it("leaves them linked to nobody, and the inviter's Household whole, when it's confirmed as they delete", async () => {
      const { hooks, householdsRepository } = afterNextLookupOrDeletion();
      const test = await samIsWaiting({ householdsRepository });
      hooks.afterLookup = async () => {
        expect((await answer(test.server, test.alex, test.waitingJoinId, "confirm")).statusCode).toBe(204);
      };

      const deleted = await deleteAccount(test.server, test.sam);

      expect([deleted.statusCode, deleted.json()]).toEqual([404, { error: "household-not-set-up" }]);
      expect(await whoIsLinked(test)).toEqual([["Alex", true], ["Sam", false]]);
      const samAgain = await test.signIn(samsIdentityToken, "google");
      expect(await progressOf(test.server, samAgain)).toEqual({ status: "not-waiting" });
      expect((await test.server.inject({ method: "GET", url: "/household", headers: test.sam })).statusCode).toBe(401);
    });

    it("leaves them linked to nobody when it's made and confirmed just after their own Household is deleted", async () => {
      const { hooks, householdsRepository } = afterNextLookupOrDeletion();
      const test = await samIsWaiting({ householdsRepository });
      await setUp(test.server, test.sam, jordanAndRiley);
      hooks.afterDeletion = async () => {
        await redeem(test.server, test.sam, test.joinCode);
        const shown = await test.server.inject({ method: "GET", url: "/household/invite", headers: test.alex });
        const { waitingJoin } = HouseholdInviteView.parse(shown.json());
        expect((await answer(test.server, test.alex, waitingJoin?.id ?? "", "confirm")).statusCode).toBe(204);
      };

      expect((await deleteAccount(test.server, test.sam)).statusCode).toBe(204);

      expect(await whoIsLinked(test)).toEqual([["Alex", true], ["Sam", false]]);
      expect((await test.server.inject({ method: "GET", url: "/household", headers: test.sam })).statusCode).toBe(401);
    });

    it("stops the inviter's own deletion when it's confirmed as they delete, erasing nothing", async () => {
      const { hooks, householdsRepository } = afterNextLookupOrDeletion();
      const test = await samIsWaiting({ householdsRepository });
      await addTopic(test.server, test.alex, { text: "Daycare costs", private: false });
      const alexsTablet = await test.signIn("alex-apple-token");
      hooks.afterLookup = async () => {
        await answer(test.server, alexsTablet, test.waitingJoinId, "confirm");
      };

      const deleted = await deleteAccount(test.server, test.alex);

      expect([deleted.statusCode, deleted.json()]).toEqual([409, { error: "other-member-linked" }]);
      expect(await whoIsLinked(test)).toEqual([["Alex", true], ["Sam", true]]);
      const inbox = await test.server.inject({ method: "GET", url: "/topics", headers: test.sam });
      expect(TopicInbox.parse(inbox.json()).topics).toMatchObject([{ text: "Daycare costs" }]);
    });

    it("can't be confirmed while their own Household is being deleted", async () => {
      const { hooks, householdsRepository } = afterNextLookupOrDeletion();
      const test = await samIsWaiting({ householdsRepository });
      await setUp(test.server, test.sam, jordanAndRiley);
      hooks.afterDeletion = async () => {
        const confirmed = await answer(test.server, test.alex, test.waitingJoinId, "confirm");
        expect([confirmed.statusCode, confirmed.json()]).toEqual([404, { error: "no-waiting-join" }]);
      };

      expect((await deleteAccount(test.server, test.sam)).statusCode).toBe(204);

      expect(await householdsRepository.findByIdentity({ provider: "google", subject: "google-alex" })).toBeUndefined();
    });

    it("keeps a Household set up on another phone as they delete, and deletes it when asked again", async () => {
      const { hooks, householdsRepository } = afterNextLookupOrDeletion();
      const { server, signIn } = makeTestServer({ householdsRepository });
      const alex = await signIn("alex-apple-token");
      await setUp(server, alex);
      hooks.afterDeletion = async () => {
        await setUp(server, await signIn("alex-apple-token"), jordanAndRiley);
      };

      const deleted = await deleteAccount(server, alex);

      expect([deleted.statusCode, deleted.json()]).toEqual([409, { error: "household-changed" }]);
      expect((await server.inject({ method: "GET", url: "/household", headers: alex })).statusCode).toBe(200);
      expect((await deleteAccount(server, alex)).statusCode).toBe(204);
    });

    type DuringDeletion = (test: Awaited<ReturnType<typeof alexInvitesSam>>) => Promise<void>;
    const alexDeletesDuring = async (steps: {
      readonly first?: readonly DuringDeletion[];
      readonly last?: readonly DuringDeletion[];
    }) => {
      const slowly = (step: DuringDeletion) => ({ module: "slow", deleteHouseholdData: async () => step(test) });
      const test = await alexInvitesSam({ erasedFirst: steps.first?.map(slowly), erasedLast: steps.last?.map(slowly) });
      await addTopic(test.server, test.alex, { text: "Daycare costs", private: false });
      return { ...test, deleted: await deleteAccount(test.server, test.alex) };
    };
    const waitUntilJoinersMayReturn: DuringDeletion = async ({ clock }) => {
      clock.set(new Date(clock.now().getTime() + A_QUARTER_OF_AN_HOUR_MS));
    };

    it("can't begin from another phone's new invite while the Household is being deleted, however long that takes", async () => {
      const inviteFromAnotherPhone: DuringDeletion = async ({ server, signIn }) => {
        const headers = await signIn("alex-apple-token");
        const invited = await server.inject({ method: "POST", url: "/household/invite", headers });
        expect([invited.statusCode, invited.json()]).toEqual([409, { error: "household-being-deleted" }]);
      };

      const { server, sam, deleted } = await alexDeletesDuring({
        first: [inviteFromAnotherPhone, waitUntilJoinersMayReturn, inviteFromAnotherPhone],
      });

      expect(deleted.statusCode).toBe(204);
      expect(await progressOf(server, sam)).toEqual({ status: "not-waiting" });
    });

    const samJoinsOnceJoinersMayReturn: DuringDeletion = async (during) => {
      const { server, alex, sam } = during;
      await waitUntilJoinersMayReturn(during);
      await redeem(server, sam, await madeCode(server, alex));
      const shown = await server.inject({ method: "GET", url: "/household/invite", headers: alex });
      const { waitingJoin } = HouseholdInviteView.parse(shown.json());
      expect((await answer(server, alex, waitingJoin?.id ?? "", "confirm")).statusCode).toBe(204);
    };

    it("stops the deletion when it's confirmed after one step took longer than joiners are kept out", async () => {
      const test = await alexDeletesDuring({ first: [samJoinsOnceJoinersMayReturn] });

      expect([test.deleted.statusCode, test.deleted.json()]).toEqual([409, { error: "other-member-linked" }]);
      expect(await whoIsLinked(test)).toEqual([["Alex", true], ["Sam", true]]);
      const inbox = await test.server.inject({ method: "GET", url: "/topics", headers: test.sam });
      expect(TopicInbox.parse(inbox.json()).topics).toMatchObject([{ text: "Daycare costs" }]);
    });

    it("keeps the Household for both when it's confirmed during the last step before the Household's own", async () => {
      const test = await alexDeletesDuring({ last: [samJoinsOnceJoinersMayReturn] });

      expect([test.deleted.statusCode, test.deleted.json()]).toEqual([409, { error: "other-member-linked" }]);
      expect(await whoIsLinked(test)).toEqual([["Alex", true], ["Sam", true]]);
    });

    it("leaves other people's waiting joins alone", async () => {
      const { server, signIn, alex, waitingJoinId } = await samIsWaiting();

      await deleteAccount(server, await signIn("jordan-apple-token"));

      expect((await answer(server, alex, waitingJoinId, "confirm")).statusCode).toBe(204);
    });

    it("keeps them signed in when it can't be withdrawn, so deleting again finishes", async () => {
      // A spy, because the 500 is logged to the console and would clutter the test output.
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const test = await samIsWaiting();
      test.householdAccessRepository.simulateOutage(new Error("database unreachable"));
      expect((await deleteAccount(test.server, test.sam)).statusCode).toBe(500);
      logged.mockRestore();
      test.householdAccessRepository.simulateOutage(undefined);

      expect((await deleteAccount(test.server, test.sam)).json()).toEqual({ error: "household-not-set-up" });

      await expectNobodyToConfirm(test);
      expect((await test.server.inject({ method: "GET", url: "/household", headers: test.sam })).statusCode).toBe(401);
    });
  });

  describe("once confirmed, at a Meeting held on one phone", () => {
    const textsOf = (topics: readonly { readonly text: string }[]) => topics.map(({ text }) => text);
    const seenBy = async (server: TestServer, headers: Headers) => ({
      inbox: textsOf(TopicInbox.parse((await server.inject({ method: "GET", url: "/topics", headers })).json()).topics),
      agenda: AgendaView.parse((await server.inject({ method: "GET", url: "/agenda", headers })).json()).sections.flatMap((section) =>
        section.kind === "new-topics" ? textsOf(section.topics) : [],
      ),
    });
    const samHasJoined = async () => {
      const test = await samIsWaiting();
      await answer(test.server, test.alex, test.waitingJoinId, "confirm");
      return test;
    };

    it("keeps Sam's Private Topics from Alex when Alex alone starts, consents and ends it", async () => {
      const { server, alex, sam } = await samHasJoined();
      await addTopic(server, sam, { text: "Feeling stretched at work", private: true });
      const { id } = MeetingView.parse((await server.inject({ method: "POST", url: "/meetings", headers: alex })).json());

      expect((await server.inject({ method: "PUT", url: `/meetings/${id}/consent`, headers: alex })).statusCode).toBe(200);
      expect(await seenBy(server, alex)).toEqual({ inbox: [], agenda: [] });
      expect((await server.inject({ method: "POST", url: `/meetings/${id}/end`, headers: alex })).statusCode).toBe(200);
      expect(await seenBy(server, alex)).toEqual({ inbox: [], agenda: [] });
    });

    it("shows Sam's Private Topics once Sam reveals them from their own phone, and refuses that once the Meeting is over", async () => {
      const { server, alex, sam } = await samHasJoined();
      await addTopic(server, sam, { text: "Feeling stretched at work", private: true });
      const { id } = MeetingView.parse((await server.inject({ method: "POST", url: "/meetings", headers: alex })).json());

      const revealed = await server.inject({ method: "PUT", url: `/meetings/${id}/reveal`, headers: sam });

      expect(revealed.statusCode).toBe(204);
      expect(await seenBy(server, alex)).toEqual({ inbox: ["Feeling stretched at work"], agenda: ["Feeling stretched at work"] });
      await server.inject({ method: "POST", url: `/meetings/${id}/end`, headers: alex });
      const afterTheEnd = await server.inject({ method: "PUT", url: `/meetings/${id}/reveal`, headers: sam });
      expect(afterTheEnd.statusCode).toBe(409);
      expect(afterTheEnd.json()).toEqual({ error: "meeting-not-in-progress" });
    });
  });

  describe("once confirmed, when someone leaves", () => {
    const leave = (server: TestServer, headers: Headers) => server.inject({ method: "POST", url: "/household/leave", headers });
    const householdOf = async (server: TestServer, headers: Headers) =>
      HouseholdView.parse((await server.inject({ method: "GET", url: "/household", headers })).json());
    const inboxOf = async (server: TestServer, headers: Headers) =>
      TopicInbox.parse((await server.inject({ method: "GET", url: "/topics", headers })).json()).topics.map(({ text }) => text);
    const samHasJoined = async () => {
      const test = await samIsWaiting();
      await answer(test.server, test.alex, test.waitingJoinId, "confirm");
      const [, sam] = (await householdOf(test.server, test.sam)).members;
      await test.server.inject({
        method: "PATCH",
        url: "/household",
        headers: test.sam,
        payload: { members: [{ id: sam?.id, email: "sam@private.example" }] },
      });
      return test;
    };
    const joinWithANewCode = async (server: TestServer, alex: Headers, joiner: Headers) => {
      await redeem(server, joiner, await madeCode(server, alex));
      const shown = await server.inject({ method: "GET", url: "/household/invite", headers: alex });
      const { waitingJoin } = HouseholdInviteView.parse(shown.json());
      expect((await answer(server, alex, waitingJoin?.id ?? "", "confirm")).statusCode).toBe(204);
    };

    it("ends only their access, on every phone, and keeps everything else for the other person", async () => {
      const { server, signIn, alex, sam, deviceTokensRepository } = await samHasJoined();
      const samsTablet = await signIn(samsIdentityToken, "google");
      await addTopic(server, sam, { text: "Daycare costs", private: false });
      await server.inject({ method: "POST", url: "/device-tokens", headers: sam, payload: { token: "ExponentPushToken[sams-phone]" } });
      const { id: householdId } = await householdOf(server, alex);
      expect(await deviceTokensRepository.devicesIn(householdId)).toHaveLength(1);

      const left = await leave(server, sam);

      expect([left.statusCode, left.body]).toEqual([204, ""]);
      for (const headers of [sam, samsTablet]) {
        expect((await server.inject({ method: "GET", url: "/household", headers })).statusCode).toBe(401);
      }
      const kept = await householdOf(server, alex);
      expect(kept.members).toEqual([
        expect.objectContaining({ name: "Alex", linked: true, you: true }),
        { id: expect.any(String), name: "Sam", loveLanguages: [], linked: false, you: false },
      ]);
      expect(await inboxOf(server, alex)).toEqual(["Daycare costs"]);
      expect(await deviceTokensRepository.devicesIn(householdId)).toEqual([]);
    });

    it("shows whoever joins in their place nothing they kept to themselves", async () => {
      const { server, signIn, alex, sam } = await samHasJoined();
      await addTopic(server, sam, { text: "Feeling stretched at work", private: true });
      await addTopic(server, sam, { text: "Daycare costs", private: false });
      await leave(server, sam);
      const jordan = await signIn("jordan-apple-token");

      await joinWithANewCode(server, alex, jordan);

      expect(await inboxOf(server, jordan)).toEqual(["Daycare costs"]);
      const exported = await server.inject({ method: "GET", url: "/household/export", headers: jordan });
      expect(exported.statusCode).toBe(200);
      expect(exported.body).toContain("Daycare costs");
      expect(exported.body).not.toContain("Feeling stretched");
      expect(exported.body).not.toContain("sam@private.example");
    });

    it("keeps a Private Topic its author revealed at a Meeting", async () => {
      const { server, alex, sam } = await samHasJoined();
      await addTopic(server, sam, { text: "Feeling stretched at work", private: true });
      const { id } = MeetingView.parse((await server.inject({ method: "POST", url: "/meetings", headers: alex })).json());
      await server.inject({ method: "PUT", url: `/meetings/${id}/consent`, headers: alex });
      await server.inject({ method: "PUT", url: `/meetings/${id}/reveal`, headers: sam });

      await leave(server, sam);

      expect(await inboxOf(server, alex)).toEqual(["Feeling stretched at work"]);
    });

    it("lets them be invited back, or set up a Household of their own", async () => {
      const { server, signIn, alex, sam } = await samHasJoined();
      await leave(server, sam);
      const samAgain = await signIn(samsIdentityToken, "google");
      expect(await progressOf(server, samAgain)).toEqual({ status: "not-waiting" });

      await joinWithANewCode(server, alex, samAgain);
      expect((await householdOf(server, samAgain)).members).toMatchObject([{ name: "Alex" }, { name: "Sam", you: true }]);

      await leave(server, samAgain);
      const samOnceMore = await signIn(samsIdentityToken, "google");
      await setUp(server, samOnceMore, jordanAndRiley);
      expect((await householdOf(server, samOnceMore)).members).toMatchObject([{ name: "Jordan", you: true }, { name: "Riley" }]);
    });

    it("refuses the last linked Member, and someone with no Household, who both stay signed in", async () => {
      const { server, signIn, alex, sam } = await samHasJoined();
      const jordan = await signIn("jordan-apple-token");
      await leave(server, sam);

      const refused = await leave(server, alex);
      const nothingToLeave = await leave(server, jordan);

      expect([refused.statusCode, refused.json()]).toEqual([409, { error: "last-linked-member" }]);
      expect((await householdOf(server, alex)).members).toHaveLength(2);
      expect([nothingToLeave.statusCode, nothingToLeave.json()]).toEqual([404, { error: "household-not-set-up" }]);
      expect(await progressOf(server, jordan)).toEqual({ status: "not-waiting" });
    });

    it("refuses to delete the Household until the other person has left, and then deletes it", async () => {
      const { server, signIn, alex, sam } = await samHasJoined();
      const refused = await server.inject({ method: "DELETE", url: "/household", headers: alex });
      expect([refused.statusCode, refused.json()]).toEqual([409, { error: "other-member-linked" }]);
      expect((await householdOf(server, sam)).members).toHaveLength(2);
      await leave(server, sam);

      expect((await server.inject({ method: "DELETE", url: "/household", headers: alex })).statusCode).toBe(204);

      const alexAgain = await signIn("alex-apple-token");
      expect((await server.inject({ method: "GET", url: "/household", headers: alexAgain })).statusCode).toBe(404);
    });
  });
});

const addTopic = async (
  server: TestServer,
  headers: { readonly authorization: string },
  payload: { readonly text: string; readonly private: boolean },
) => {
  const added = await server.inject({ method: "POST", url: "/topics", headers, payload });
  return TopicView.parse(added.json());
};

describe("/topics", () => {
  const inboxOf = async (server: TestServer, headers: { readonly authorization: string }) => {
    const response = await server.inject({ method: "GET", url: "/topics", headers });
    return TopicInbox.parse(response.json()).topics.map(({ text }) => text);
  };

  it("adds Topics to the Household's inbox, in order", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    const [you] = await setUp(server, headers);

    const added = await server.inject({
      method: "POST",
      url: "/topics",
      headers,
      payload: { text: "  Plan a weekend away ", private: false },
    });
    await addTopic(server, headers, { text: "Daycare costs", private: true });

    expect(added.statusCode).toBe(201);
    expect(added.json()).toEqual({
      id: expect.any(String),
      text: "Plan a weekend away",
      private: false,
      author: you?.id,
    });
    expect(await inboxOf(server, headers)).toEqual(["Plan a weekend away", "Daycare costs"]);
  });

  it("adds a Topic from the partner, who hasn't signed in", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    const [, sam] = await setUp(server, headers);

    const added = await server.inject({
      method: "POST",
      url: "/topics",
      headers,
      payload: { text: "Daycare costs", private: false, author: sam?.id },
    });

    expect(added.statusCode).toBe(201);
    expect(added.json()).toEqual({ id: expect.any(String), text: "Daycare costs", private: false, author: sam?.id });
  });

  it("returns 403 for a private Topic from the partner, adding nothing", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    const [, sam] = await setUp(server, headers);

    const refused = await server.inject({
      method: "POST",
      url: "/topics",
      headers,
      payload: { text: "Daycare costs", private: true, author: sam?.id },
    });

    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toEqual({ error: "not-topic-author" });
    expect(await inboxOf(server, headers)).toEqual([]);
  });

  it("returns the same 422 for a Topic from another Household's Member as from no one's, adding nothing", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, alex);
    const [jordanMember, riley] = await setUp(server, jordan, jordanAndRiley);
    const noOnesId = "4e000000-0000-4000-8000-000000000001";

    for (const author of [jordanMember?.id, riley?.id, noOnesId]) {
      const refused = await server.inject({
        method: "POST",
        url: "/topics",
        headers: alex,
        payload: { text: "Daycare costs", private: false, author },
      });
      expect(refused.statusCode).toBe(422);
      expect(refused.json()).toEqual({ error: "member-not-in-household" });
    }
    expect(await inboxOf(server, alex)).toEqual([]);
    expect(await inboxOf(server, jordan)).toEqual([]);
  });

  it("accepts emoji built with the zero-width joiner", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);
    const familyTrip = "Family trip \u{1F468}\u200D\u{1F469}\u200D\u{1F467}";

    const added = await server.inject({
      method: "POST",
      url: "/topics",
      headers,
      payload: { text: familyTrip, private: false },
    });

    expect(added.statusCode).toBe(201);
    expect(await inboxOf(server, headers)).toEqual([familyTrip]);
  });

  it("lists, edits, exports and removes a stored Topic whose text the Topic text rule would refuse", async () => {
    const { server, signIn, householdsRepository, topicsRepository } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    const [you] = await setUp(server, headers);
    const household = await householdsRepository.findByIdentity(alexIdentity);
    if (!household || !you) throw new Error("The Household was set up");
    const spoofed = {
      id: TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
      author: you.id,
      text: "Daycare \u202Estsoc",
      privateSince: null,
      position: 0,
      addedAt: now,
    };
    await topicsRepository.add(household.id, { topic: spoofed, addedBy: alexIdentity, inboxHoldsAtMost: MAX_OPEN_TOPICS });
    const view = { id: spoofed.id, text: spoofed.text, private: true, author: you.id };

    const edited = await server.inject({
      method: "PATCH",
      url: `/topics/${spoofed.id}`,
      headers,
      payload: { private: true },
    });
    const listed = await server.inject({ method: "GET", url: "/topics", headers });
    const exported = await server.inject({ method: "GET", url: "/household/export", headers });
    const removed = await server.inject({ method: "DELETE", url: `/topics/${spoofed.id}`, headers });

    expect(edited.json()).toEqual(view);
    expect(TopicInbox.parse(listed.json()).topics).toEqual([view]);
    expect(HouseholdExport.parse(exported.json()).sections["topics"]).toEqual([
      { ...view, addedAt: now.toISOString() },
    ]);
    expect(removed.statusCode).toBe(204);
    expect(await inboxOf(server, headers)).toEqual([]);
  });

  it("edits a Topic, marking it private", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);
    const topic = await addTopic(server, headers, { text: "Daycare", private: false });

    const edited = await server.inject({
      method: "PATCH",
      url: `/topics/${topic.id}`,
      headers,
      payload: { text: "Daycare costs", private: true },
    });

    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toEqual({ ...topic, text: "Daycare costs", private: true });
  });

  it("removes a Topic", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);
    const topic = await addTopic(server, headers, { text: "Daycare costs", private: false });
    await addTopic(server, headers, { text: "Plan a weekend away", private: false });

    const removed = await server.inject({ method: "DELETE", url: `/topics/${topic.id}`, headers });

    expect(removed.statusCode).toBe(204);
    expect(removed.body).toBe("");
    expect(await inboxOf(server, headers)).toEqual(["Plan a weekend away"]);
  });

  it("reorders the inbox", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);
    const daycare = await addTopic(server, headers, { text: "Daycare costs", private: false });
    const weekend = await addTopic(server, headers, { text: "Plan a weekend away", private: false });

    const reordered = await server.inject({
      method: "PUT",
      url: "/topics/order",
      headers,
      payload: { order: [weekend.id, daycare.id] },
    });

    expect(reordered.statusCode).toBe(200);
    expect(reordered.json()).toEqual({ topics: [weekend, daycare] });
    expect(await inboxOf(server, headers)).toEqual(["Plan a weekend away", "Daycare costs"]);
  });

  it("returns 409 for an order from an out-of-date inbox", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);
    const daycare = await addTopic(server, headers, { text: "Daycare costs", private: false });
    await addTopic(server, headers, { text: "Plan a weekend away", private: false });

    const response = await server.inject({
      method: "PUT",
      url: "/topics/order",
      headers,
      payload: { order: [daycare.id] },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "order-out-of-date" });
  });

  it("returns 409 once the inbox is full", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);
    for (let i = 0; i < MAX_OPEN_TOPICS; i++) {
      await addTopic(server, headers, { text: `Topic ${i}`, private: false });
    }

    const response = await server.inject({
      method: "POST",
      url: "/topics",
      headers,
      payload: { text: "One more", private: false },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "topic-inbox-full" });
  });

  it("never shows, edits or removes another Household's Topic", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, alex);
    await setUp(server, jordan, jordanAndRiley);
    const jordans = await addTopic(server, jordan, { text: "Holiday plans", private: false });

    const edited = await server.inject({
      method: "PATCH",
      url: `/topics/${jordans.id}`,
      headers: alex,
      payload: { text: "Mine now" },
    });
    const removed = await server.inject({ method: "DELETE", url: `/topics/${jordans.id}`, headers: alex });

    expect(await inboxOf(server, alex)).toEqual([]);
    expect(edited.statusCode).toBe(404);
    expect(edited.json()).toEqual({ error: "topic-not-found" });
    expect(removed.statusCode).toBe(404);
    expect(removed.json()).toEqual({ error: "topic-not-found" });
    expect(await inboxOf(server, jordan)).toEqual(["Holiday plans"]);
  });

  it.each([
    ["GET", "/topics", undefined],
    ["POST", "/topics", { text: "Daycare costs", private: false }],
    ["PATCH", "/topics/1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9", { text: "Daycare costs" }],
    ["DELETE", "/topics/1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9", undefined],
    ["PUT", "/topics/order", { order: [] }],
  ] as const)("%s %s returns 404 household-not-set-up before setup", async (method, url, payload) => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method,
      url,
      headers: await signIn("alex-apple-token"),
      ...(payload ? { payload } : {}),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it.each([
    ["POST", "/topics", { text: "   ", private: false }],
    ["POST", "/topics", { text: "Daycare costs" }],
    ["POST", "/topics", { text: "Daycare costs", private: false, author: "Sam" }],
    ["POST", "/topics", { text: "Daycare costs", private: false, author: null }],
    ["POST", "/topics", { text: "Daycare costs", private: false, author: "" }],
    ["POST", "/topics", { text: "Daycare \u202Estsoc", private: false }],
    ["POST", "/topics", { text: "Daycare\u2028costs", private: false }],
    ["POST", "/topics", { text: "\u200B\u200B", private: false }],
    ["PATCH", "/topics/1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9", { text: "Daycare \u202Estsoc" }],
    ["PATCH", "/topics/not-a-topic-id", { text: "Daycare costs" }],
    ["PATCH", "/topics/1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9", {}],
    ["DELETE", "/topics/not-a-topic-id", undefined],
    ["PUT", "/topics/order", { order: ["not-a-topic-id"] }],
  ] as const)("%s %s returns 400 for a malformed request", async (method, url, payload) => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);

    const response = await server.inject({ method, url, headers, ...(payload ? { payload } : {}) });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });

  it("returns 401 without a session", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({ method: "GET", url: "/topics" });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: "not-signed-in" });
  });
});

const everyOtherTuesday = {
  cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
  time: "19:00",
};

const alexAndSamSignedIn = async () => {
  const test = makeTestServer();
  const headers = await test.signIn("alex-apple-token");
  const created = await test.server.inject({
    method: "POST",
    url: "/household",
    headers,
    payload: alexAndSam,
  });
  const household = HouseholdView.parse(created.json());
  const [you] = household.members;
  await test.server.inject({
    method: "PATCH",
    url: "/household",
    headers,
    payload: { members: [{ id: you?.id, email: "alex@example.com" }] },
  });
  return { ...test, headers, householdId: household.id };
};

describe("changing the Household's time zone", () => {
  it("keeps the Meetings' wall-clock time in the new zone, and moves both calendars' event", async () => {
    const { server, headers, calendars } = await alexAndSamSignedIn();
    await server.inject({ method: "PUT", url: "/meeting-schedule", headers, payload: everyOtherTuesday });

    const changed = await server.inject({
      method: "PATCH",
      url: "/household",
      headers,
      payload: { members: [], timeZone: "Europe/London" },
    });
    const schedule = MeetingScheduleView.parse(
      (await server.inject({ method: "GET", url: "/meeting-schedule", headers })).json(),
    );

    expect(changed.statusCode).toBe(200);
    expect(HouseholdView.parse(changed.json()).timeZone).toBe("Europe/London");
    expect(schedule.upcoming[0]).toMatchObject({ date: "2026-11-03", time: "19:00", startsAt: "2026-11-03T19:00:00.000Z" });
    expect(calendars.calendarOf("sam@example.com")).toEqual([
      expect.objectContaining({ sequence: 1, timeZone: "Europe/London" }),
    ]);
  });

  it("limits how often one person can edit their Household, from any address, leaving other people alone", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, alex);
    await setUp(server, jordan, jordanAndRiley);
    const editAs = (headers: { readonly authorization: string }, remoteAddress: string) =>
      server.inject({
        method: "PATCH",
        url: "/household",
        headers,
        remoteAddress,
        payload: { members: [], timeZone: "Europe/London" },
      });

    for (let i = 0; i < HOUSEHOLD_EDITS_PER_MINUTE; i++) {
      expect((await editAs(alex, `198.51.100.${(i % 2) + 1}`)).statusCode).toBe(200);
    }
    const limited = await editAs(alex, "198.51.100.3");

    expectRateLimited(limited);
    const loaded = await server.inject({ method: "GET", url: "/household", headers: alex });
    expect(loaded.statusCode).toBe(200);
    expect((await editAs(jordan, "198.51.100.3")).statusCode).toBe(200);
  });

  it("treats another spelling of the Household's zone as no change: keeps its spelling and sends no invite", async () => {
    const { server, headers, calendars } = await alexAndSamSignedIn();
    const setZone = (timeZone: string) =>
      server.inject({ method: "PATCH", url: "/household", headers, payload: { members: [], timeZone } });
    await setZone("Europe/Kiev");
    await server.inject({ method: "PUT", url: "/meeting-schedule", headers, payload: everyOtherTuesday });

    const respelled = await setZone("Europe/Kyiv");

    expect(respelled.statusCode).toBe(200);
    expect(HouseholdView.parse(respelled.json()).timeZone).toBe("Europe/Kiev");
    expect(calendars.calendarOf("sam@example.com")).toEqual([
      expect.objectContaining({ sequence: 0, timeZone: "Europe/Kiev" }),
    ]);
  });

  it("changes a Member's name and email and the zone in one edit, and sends the new address the event in the new zone", async () => {
    const { server, headers, calendars } = await alexAndSamSignedIn();
    await server.inject({ method: "PUT", url: "/meeting-schedule", headers, payload: everyOtherTuesday });
    const household = () => server.inject({ method: "GET", url: "/household", headers });
    const sam = HouseholdView.parse((await household()).json()).members.find((member) => !member.you);

    await server.inject({
      method: "PATCH",
      url: "/household",
      headers,
      payload: { members: [{ id: sam?.id, name: "Samuel", email: "samuel@example.com" }], timeZone: "Europe/London" },
    });

    const stored = HouseholdView.parse((await household()).json());
    expect(stored.timeZone).toBe("Europe/London");
    expect(stored.members.find((member) => !member.you)).toMatchObject({ name: "Samuel", email: "samuel@example.com" });
    expect(calendars.calendarOf("samuel@example.com")).toEqual([
      expect.objectContaining({ sequence: 1, timeZone: "Europe/London" }),
    ]);
    expect(calendars.calendarOf("sam@example.com")).toEqual([]);
  });

  it("returns 400 for a zone that isn't an IANA zone", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({
      method: "PATCH",
      url: "/household",
      headers,
      payload: { members: [], timeZone: "+01:00" },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe("/meeting-schedule", () => {
  it("sets the schedule, puts it in both Members' calendars, and returns it", async () => {
    const { server, headers, calendars } = await alexAndSamSignedIn();

    const saved = await server.inject({ method: "PUT", url: "/meeting-schedule", headers, payload: everyOtherTuesday });
    const loaded = await server.inject({ method: "GET", url: "/meeting-schedule", headers });

    expect(saved.statusCode).toBe(200);
    const { schedule, invites, sentTo } = MeetingScheduleSaved.parse(saved.json());
    expect(invites).toBe("sent");
    expect(sentTo).toHaveLength(2);
    expect(schedule.upcoming[0]).toMatchObject({ date: "2026-11-03", time: "19:00", startsAt: "2026-11-04T00:00:00.000Z" });
    expect(MeetingScheduleView.parse(loaded.json())).toEqual(schedule);
    expect(calendars.calendarOf("alex@example.com")).toHaveLength(1);
    expect(calendars.calendarOf("sam@example.com")).toHaveLength(1);
  });

  it("returns 404 no-meeting-schedule until one is set", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method: "GET", url: "/meeting-schedule", headers });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "no-meeting-schedule" });
  });

  it("returns 404 household-not-set-up before setup", async () => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "PUT",
      url: "/meeting-schedule",
      headers: await signIn("alex-apple-token"),
      payload: everyOtherTuesday,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it("returns 422 too-far-ahead for a first Meeting more than a year ahead", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({
      method: "PUT",
      url: "/meeting-schedule",
      headers,
      payload: { ...everyOtherTuesday, startsOn: "9999-12-28" },
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({ error: "too-far-ahead" });
  });

  it.each([
    ["every five weeks", { ...everyOtherTuesday, cadence: { kind: "every-n-weeks", interval: 5, weekday: "tuesday" } }],
  ])("returns 400 for a schedule of %s", async (_, payload) => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method: "PUT", url: "/meeting-schedule", headers, payload });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });

  it("holds Meetings in the Household's time zone, whatever zone an older app sends", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const saved = await server.inject({
      method: "PUT",
      url: "/meeting-schedule",
      headers,
      payload: { ...everyOtherTuesday, timeZone: "Europe/London" },
    });

    const { schedule } = MeetingScheduleSaved.parse(saved.json());
    expect(schedule.timeZone).toBe("America/New_York");
    expect(schedule.upcoming[0]).toMatchObject({ time: "19:00", startsAt: "2026-11-04T00:00:00.000Z" });
  });

  describe("occurrences", () => {
    const withSchedule = async () => {
      const test = await alexAndSamSignedIn();
      await test.server.inject({
        method: "PUT",
        url: "/meeting-schedule",
        headers: test.headers,
        payload: everyOtherTuesday,
      });
      return test;
    };

    it("skips one Meeting and moves another, leaving the recurrence alone", async () => {
      const { server, headers } = await withSchedule();

      await server.inject({
        method: "PUT",
        url: "/meeting-schedule/occurrences/2026-11-17",
        headers,
        payload: { kind: "skip" },
      });
      const moved = await server.inject({
        method: "PUT",
        url: "/meeting-schedule/occurrences/2026-12-01",
        headers,
        payload: { kind: "move", date: "2026-12-02", time: "18:00" },
      });

      expect(moved.statusCode).toBe(200);
      const { schedule } = MeetingScheduleSaved.parse(moved.json());
      expect(schedule.cadence).toEqual(everyOtherTuesday.cadence);
      expect(schedule.upcoming.slice(0, 3)).toMatchObject([
        { occurrence: "2026-11-03", status: "scheduled" },
        { occurrence: "2026-11-17", status: "skipped" },
        { occurrence: "2026-12-01", date: "2026-12-02", time: "18:00", status: "moved" },
      ]);
    });

    it("returns 422 for a day the schedule holds no Meeting on", async () => {
      const { server, headers } = await withSchedule();

      const response = await server.inject({
        method: "PUT",
        url: "/meeting-schedule/occurrences/2026-11-10",
        headers,
        payload: { kind: "skip" },
      });

      expect(response.statusCode).toBe(422);
      expect(response.json()).toEqual({ error: "not-an-occurrence" });
    });

    it("returns 404 no-meeting-schedule without a schedule", async () => {
      const { server, headers } = await alexAndSamSignedIn();

      const response = await server.inject({
        method: "PUT",
        url: "/meeting-schedule/occurrences/2026-11-03",
        headers,
        payload: { kind: "skip" },
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: "no-meeting-schedule" });
    });

    it.each([
      ["a date that isn't one", "/meeting-schedule/occurrences/next-tuesday", { kind: "skip" }],
      ["an unknown change", "/meeting-schedule/occurrences/2026-11-03", { kind: "cancel" }],
    ])("returns 400 for %s", async (_, url, payload) => {
      const { server, headers } = await withSchedule();

      const response = await server.inject({ method: "PUT", url, headers, payload });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: "invalid-request" });
    });
  });
});

describe("POST /meetings", () => {
  it("starts an unscheduled Meeting now, and joins it when asked again", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const started = await server.inject({ method: "POST", url: "/meetings", headers });
    const again = await server.inject({ method: "POST", url: "/meetings", headers });

    expect(started.statusCode).toBe(201);
    expect(MeetingView.parse(started.json())).toEqual({
      id: expect.any(String),
      status: "in-progress",
      startedAt: now.toISOString(),
      consent: null,
      failureReason: null,
      heldOn: { kind: "this-phone" },
      uploadSlotNumber: 0,
    });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(started.json());
  });

  it("returns 429 too-many-meetings-today for a sixth Meeting in a day, starting none", async () => {
    const test = await alexAndSamSignedIn();
    await holdUploadedMeetings(MAX_MEETINGS_PER_DAY, test);

    const response = await test.server.inject({ method: "POST", url: "/meetings", headers: test.headers });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toEqual({ error: "too-many-meetings-today" });
    expect(await test.meetingsRepository.allFor(test.householdId)).toHaveLength(MAX_MEETINGS_PER_DAY);
  });

  it("returns 404 household-not-set-up before setup", async () => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({ method: "POST", url: "/meetings", headers: await signIn("alex-apple-token") });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });
});

const startedMeeting = async (server: TestServer, headers: { readonly authorization: string }) =>
  MeetingView.parse((await server.inject({ method: "POST", url: "/meetings", headers })).json());

describe("the phone a request comes from", () => {
  it("holds the Meeting it started: the same Member's other phone is told so, and its slot, confirm and discard are refused", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    const from = (phoneId: string) => ({ ...headers, "lovekeep-phone-id": phoneId });
    const { id } = await startedMeeting(server, from(phone));
    await server.inject({ method: "PUT", url: `/meetings/${id}/consent`, headers: from(phone) });

    const agenda = await server.inject({ method: "GET", url: "/agenda", headers: from(tablet) });
    const meeting = await server.inject({ method: "GET", url: `/meetings/${id}`, headers: from(tablet) });
    const slotFor = (phoneId: string) => server.inject({ method: "POST", url: `/meetings/${id}/upload-slot`, headers: from(phoneId) });
    const refusals = [
      await slotFor(tablet),
      await server.inject({ method: "PUT", url: `/meetings/${id}/upload`, headers: from(tablet) }),
      await server.inject({ method: "POST", url: `/meetings/${id}/discard-recording`, headers: from(tablet), payload: { slotNumber: 0 } }),
    ];

    expect(AgendaView.parse(agenda.json()).meeting).toMatchObject({ kind: "in-progress", heldOn: { kind: "your-other-phone" } });
    expect(MeetingView.parse(meeting.json()).heldOn).toEqual({ kind: "your-other-phone" });
    for (const refused of refusals) expect([refused.statusCode, refused.json()]).toEqual([403, { error: "not-recording-phone" }]);
    expect((await slotFor(phone)).statusCode).toBe(201);
  });

  it("is refused with 400 when its id isn't one the app makes", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method: "POST", url: "/meetings", headers: { ...headers, "lovekeep-phone-id": "Alex's phone" } });

    expect([response.statusCode, response.json()]).toEqual([400, { error: "invalid-request" }]);
  });
});

describe("PUT /meetings/:id/consent", () => {
  it("stores Consent on the Meeting, naming both Members, with the caller recording", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    const [alex, sam] = HouseholdView.parse((await server.inject({ method: "GET", url: "/household", headers })).json()).members;
    const meeting = await startedMeeting(server, headers);

    const response = await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/consent`, headers });

    expect(response.statusCode).toBe(200);
    expect(MeetingView.parse(response.json()).consent).toEqual({
      givenAt: now.toISOString(),
      recordingMemberId: alex?.id,
      members: [
        { id: alex?.id, name: "Alex" },
        { id: sam?.id, name: "Sam" },
      ],
    });
  });

  it("returns 409 meeting-not-in-progress for a Meeting that's over, and leaves it without Consent", async () => {
    const { server, headers, householdId, meetingsRepository } = await alexAndSamSignedIn();
    const meeting = await startedMeeting(server, headers);
    await storeUploaded(meetingsRepository, { householdId, id: meeting.id });

    const response = await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/consent`, headers });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "meeting-not-in-progress" });
    expect((await meetingsRepository.find(householdId, meeting.id))?.consent).toBeUndefined();
  });

  it("returns 404 meeting-not-found for another Household's Meeting, and leaves it without Consent", async () => {
    const { server, headers, signIn } = await alexAndSamSignedIn();
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, jordan, jordanAndRiley);
    const jordansMeeting = await startedMeeting(server, jordan);

    const response = await server.inject({ method: "PUT", url: `/meetings/${jordansMeeting.id}/consent`, headers });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "meeting-not-found" });
    expect((await startedMeeting(server, jordan)).consent).toBeNull();
  });

  it("returns 404 household-not-set-up before setup", async () => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "PUT",
      url: "/meetings/7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d/consent",
      headers: await signIn("alex-apple-token"),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it("returns 400 for an id that isn't a Meeting's", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method: "PUT", url: "/meetings/this-one/consent", headers });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("PUT /meetings/:id/reveal", () => {
  it("returns 404 meeting-not-found for another Household's Meeting", async () => {
    const { server, headers, signIn } = await alexAndSamSignedIn();
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, jordan, jordanAndRiley);
    const jordansMeeting = await startedMeeting(server, jordan);

    const response = await server.inject({ method: "PUT", url: `/meetings/${jordansMeeting.id}/reveal`, headers });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "meeting-not-found" });
  });

  it("returns 400 for an id that isn't a Meeting's", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method: "PUT", url: "/meetings/this-one/reveal", headers });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("GET /agenda", () => {
  it("previews the next Meeting with the inbox's Topics", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    await server.inject({ method: "PUT", url: "/meeting-schedule", headers, payload: everyOtherTuesday });
    await server.inject({ method: "POST", url: "/topics", headers, payload: { text: "Plan a weekend away", private: false } });
    const comingUp = await addImportantDate(server, headers, { ...momsBirthday, month: 11, day: 20 });

    const response = await server.inject({ method: "GET", url: "/agenda", headers });

    expect(response.statusCode).toBe(200);
    const agenda = AgendaView.parse(response.json());
    expect(agenda.meeting).toEqual({
      kind: "scheduled",
      startsAt: "2026-11-04T00:00:00.000Z",
      timeZone: "America/New_York",
    });
    expect(agenda.sections).toEqual([
      { kind: "new-topics", topics: [expect.objectContaining({ text: "Plan a weekend away" })] },
      { kind: "important-dates", importantDates: [{ importantDate: comingUp, on: "2026-11-20" }] },
    ]);
  });

  it("returns 404 household-not-set-up before setup", async () => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({ method: "GET", url: "/agenda", headers: await signIn("alex-apple-token") });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });
});

const consentedMeeting = async (server: TestServer, headers: { readonly authorization: string }) => {
  const meeting = await startedMeeting(server, headers);
  await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/consent`, headers });
  return meeting;
};

const uploadedMeeting = async (test: Awaited<ReturnType<typeof alexAndSamSignedIn>>) => {
  const meeting = await consentedMeeting(test.server, test.headers);
  const slot = UploadSlotView.parse(
    (await test.server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers: test.headers })).json(),
  );
  test.audioStore.receive(slot, recording);
  return meeting;
};

const holdUploadedMeetings = async (count: number, test: Awaited<ReturnType<typeof alexAndSamSignedIn>>) => {
  test.entitlementProvider.subscribe(test.householdId);
  for (let held = 0; held < count; held += 1) {
    const meeting = await uploadedMeeting(test);
    await test.server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers: test.headers });
  }
};

describe("GET /meetings/:id", () => {
  it("tells the Meeting's status, uploaded once the upload is confirmed", async () => {
    const test = await alexAndSamSignedIn();
    const { server, headers } = test;
    const meeting = await uploadedMeeting(test);
    const before = await server.inject({ method: "GET", url: `/meetings/${meeting.id}`, headers });
    await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers });

    const after = await server.inject({ method: "GET", url: `/meetings/${meeting.id}`, headers });

    expect(before.statusCode).toBe(200);
    expect(MeetingView.parse(before.json())).toMatchObject({ id: meeting.id, status: "in-progress" });
    expect(MeetingView.parse(after.json())).toMatchObject({ id: meeting.id, status: "uploaded" });
  });

  it("returns 404 meeting-not-found for another Household's Meeting", async () => {
    const { server, headers, signIn } = await alexAndSamSignedIn();
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, jordan, jordanAndRiley);
    const jordansMeeting = await consentedMeeting(server, jordan);

    const response = await server.inject({ method: "GET", url: `/meetings/${jordansMeeting.id}`, headers });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "meeting-not-found" });
  });

  it("returns 404 household-not-set-up before setup", async () => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "GET",
      url: "/meetings/7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      headers: await signIn("alex-apple-token"),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it("returns 400 for an id that isn't a Meeting's", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method: "GET", url: "/meetings/this-one", headers });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

const confirmedMeeting = async (test: Awaited<ReturnType<typeof alexAndSamSignedIn>>) => {
  const meeting = await uploadedMeeting(test);
  await test.server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers: test.headers });
  return meeting;
};

const summarizedMeeting = async (test: Awaited<ReturnType<typeof alexAndSamSignedIn>>) => {
  const meeting = await confirmedMeeting(test);
  const summary = summaryFixture({ householdId: test.householdId, id: meeting.id }, "2026-11-01T10:30:00.000Z", 1);
  await test.meetingsRepository.startProcessing(test.householdId, meeting.id, lease);
  await test.summariesRepository.save(summary, lease);
  await test.meetingsRepository.endProcessing(test.householdId, meeting.id, lease, { status: "summarized" });
  return { meeting, summary };
};

describe("GET /meetings", () => {
  it("lists the Household's past Meetings with their status, leaving out the one in progress", async () => {
    const test = await alexAndSamSignedIn();
    const { meeting: summarized } = await summarizedMeeting(test);
    await consentedMeeting(test.server, test.headers);

    const response = await test.server.inject({ method: "GET", url: "/meetings", headers: test.headers });

    expect(response.statusCode).toBe(200);
    expect(PastMeetings.parse(response.json())).toEqual({
      meetings: [expect.objectContaining({ id: summarized.id, status: "summarized" })],
      nextBefore: null,
    });
  });

  it("lists only the Meetings that started before the given time", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await confirmedMeeting(test);

    const atItsStart = await test.server.inject({
      method: "GET",
      url: `/meetings?before=${encodeURIComponent(meeting.startedAt)}`,
      headers: test.headers,
    });
    const justAfter = await test.server.inject({
      method: "GET",
      url: `/meetings?before=${encodeURIComponent(new Date(Date.parse(meeting.startedAt) + 1).toISOString())}`,
      headers: test.headers,
    });

    expect(PastMeetings.parse(atItsStart.json()).meetings).toEqual([]);
    expect(PastMeetings.parse(justAfter.json()).meetings).toEqual([expect.objectContaining({ id: meeting.id })]);
  });

  it("returns 400 for a start that isn't a time", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method: "GET", url: "/meetings?before=last-week", headers });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });

  it("returns 404 household-not-set-up before setup", async () => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({ method: "GET", url: "/meetings", headers: await signIn("alex-apple-token") });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });
});

describe("GET /meetings/:id/summary and /transcript", () => {
  it("gives a summarized Meeting's Summary, and its Transcript apart", async () => {
    const test = await alexAndSamSignedIn();
    const { meeting, summary } = await summarizedMeeting(test);

    const summaryResponse = await test.server.inject({ method: "GET", url: `/meetings/${meeting.id}/summary`, headers: test.headers });
    const transcriptResponse = await test.server.inject({
      method: "GET",
      url: `/meetings/${meeting.id}/transcript`,
      headers: test.headers,
    });

    expect(summaryResponse.statusCode).toBe(200);
    expect(summaryResponse.headers["cache-control"]).toBe("no-store");
    expect(transcriptResponse.headers["cache-control"]).toBe("no-store");
    expect(SummaryView.parse(summaryResponse.json())).toEqual({
      meetingId: meeting.id,
      startedAt: meeting.startedAt,
      decisions: summary.decisions,
      actionItems: summary.actionItems,
      memories: summary.memories,
    });
    expect(transcriptResponse.statusCode).toBe(200);
    expect(Transcript.parse(transcriptResponse.json())).toEqual(summary.transcript);
  });

  it.each(["summary", "transcript"])("returns 409 not-summarized for the %s of a Meeting still to be processed", async (part) => {
    const test = await alexAndSamSignedIn();
    const meeting = await confirmedMeeting(test);

    const response = await test.server.inject({ method: "GET", url: `/meetings/${meeting.id}/${part}`, headers: test.headers });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "not-summarized" });
  });

  it.each(["summary", "transcript"])("returns 404 meeting-not-found for the %s of another Household's Meeting", async (part) => {
    const test = await alexAndSamSignedIn();
    const { meeting } = await summarizedMeeting(test);
    const jordan = await test.signIn("jordan-apple-token");
    await setUp(test.server, jordan, jordanAndRiley);

    const response = await test.server.inject({ method: "GET", url: `/meetings/${meeting.id}/${part}`, headers: jordan });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "meeting-not-found" });
  });

  it.each(["summary", "transcript"])("returns 400 for the %s of an id that isn't a Meeting's", async (part) => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method: "GET", url: `/meetings/this-one/${part}`, headers });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("POST /meetings/:id/upload-slot", () => {
  it("hands out a fifteen-minute slot through which the audio reaches the Audio store", async () => {
    const { server, headers, householdId, audioStore } = await alexAndSamSignedIn();
    const meeting = await consentedMeeting(server, headers);

    const response = await server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers });

    expect(response.statusCode).toBe(201);
    const slot = UploadSlotView.parse(response.json());
    expect(slot).toMatchObject({ method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt: "2026-11-01T09:45:00.000Z" });
    expect(audioStore.receive(slot, recording)).toBe("stored");
    expect(audioStore.uploadOf({ householdId, meetingId: meeting.id })?.sizeBytes).toBe(recording.byteLength);
  });

  it.each([{ recording: "first" }, { after: "first" }, { after: -1 }, { after: 0.5 }, { after: 1e300 }, { after: null }])(
    "returns 400 when the recording it's for, or the slot it follows, isn't a slot number: %j",
    async (payload) => {
      const { server, headers } = await alexAndSamSignedIn();
      const meeting = await consentedMeeting(server, headers);

      const response = await server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers, payload });

      expect([response.statusCode, response.json()]).toEqual([400, { error: "invalid-request" }]);
    },
  );

  it("returns 409 upload-slot-changed for a request that follows an older slot", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    const meeting = await consentedMeeting(server, headers);
    const follow = (after: number) =>
      server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers, payload: { after } });

    expect((await follow(0)).statusCode).toBe(201);
    const late = await follow(0);

    expect([late.statusCode, late.json()]).toEqual([409, { error: "upload-slot-changed" }]);
  });

  it("returns 409 consent-missing for a Meeting without Consent", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    const meeting = MeetingView.parse((await server.inject({ method: "POST", url: "/meetings", headers })).json());

    const response = await server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "consent-missing" });
  });

  it("returns 404 meeting-not-found for another Household's Meeting", async () => {
    const { server, headers, signIn } = await alexAndSamSignedIn();
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, jordan, jordanAndRiley);
    const jordansMeeting = await consentedMeeting(server, jordan);

    const response = await server.inject({ method: "POST", url: `/meetings/${jordansMeeting.id}/upload-slot`, headers });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "meeting-not-found" });
  });

  it("returns 429 too-many-meetings-today for a Meeting beyond the day's five, however it came to be stored", async () => {
    const test = await alexAndSamSignedIn();
    const { server, headers } = test;
    await holdUploadedMeetings(MAX_MEETINGS_PER_DAY, test);
    const sixth = { id: MeetingId.parse(randomUUID()) };
    await test.meetingsRepository.add({ id: sixth.id, householdId: test.householdId, status: "in-progress", startedAt: now });
    await server.inject({ method: "PUT", url: `/meetings/${sixth.id}/consent`, headers });

    const response = await server.inject({ method: "POST", url: `/meetings/${sixth.id}/upload-slot`, headers });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toEqual({ error: "too-many-meetings-today" });
  });

  it("returns 402 no-entitlement once the free Meeting is uploaded, while every Meeting stays readable", async () => {
    const test = await alexAndSamSignedIn();
    const { server, headers } = test;
    await holdUploadedMeetings(1, test);
    test.entitlementProvider.lapse(test.householdId);
    const [free] = await test.meetingsRepository.allFor(test.householdId);
    const next = await consentedMeeting(server, headers);

    const response = await server.inject({ method: "POST", url: `/meetings/${next.id}/upload-slot`, headers });

    expect(response.statusCode).toBe(402);
    expect(response.json()).toEqual({ error: "no-entitlement" });
    expect((await server.inject({ method: "GET", url: `/meetings/${free?.id}`, headers })).statusCode).toBe(200);
  });

  it("returns 400 for an id that isn't a Meeting's", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method: "POST", url: "/meetings/this-one/upload-slot", headers });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("PUT /meetings/:id/upload", () => {

  it("marks the Meeting uploaded, refuses it another slot, and lets the next Meeting start", async () => {
    const test = await alexAndSamSignedIn();
    const { server, headers } = test;
    const meeting = await uploadedMeeting(test);

    const confirmed = await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers });
    const again = await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers });
    const slot = await server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers });
    const next = await server.inject({ method: "POST", url: "/meetings", headers });

    expect(confirmed.statusCode).toBe(200);
    expect(MeetingView.parse(confirmed.json())).toMatchObject({ id: meeting.id, status: "uploaded" });
    expect(again.json()).toEqual(confirmed.json());
    expect(slot.statusCode).toBe(409);
    expect(slot.json()).toEqual({ error: "meeting-not-in-progress" });
    expect(next.statusCode).toBe(201);
  });

  it("returns 409 consent-missing for a Meeting without Consent", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    const meeting = MeetingView.parse((await server.inject({ method: "POST", url: "/meetings", headers })).json());

    const response = await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "consent-missing" });
  });

  it("returns 402 no-entitlement once another Meeting spent the Household's free one", async () => {
    const test = await alexAndSamSignedIn();
    await holdUploadedMeetings(1, test);
    test.entitlementProvider.lapse(test.householdId);
    const next = await consentedMeeting(test.server, test.headers);

    const response = await test.server.inject({ method: "PUT", url: `/meetings/${next.id}/upload`, headers: test.headers });

    expect(response.statusCode).toBe(402);
    expect(response.json()).toEqual({ error: "no-entitlement" });
  });

  it("returns 403 not-recording-member to another linked Member, for the slot, the confirm and the discard", async () => {
    const [alexMember] = alexAndSamFixture.members;
    const alexAndJordan: Household = { ...alexAndSamFixture, members: [alexMember, jordanMember] };
    const test = makeTestServer({ householdsRepository: makeFakeHouseholdsRepository([alexAndJordan]) });
    const alex = await test.signIn("alex-apple-token");
    const jordan = await test.signIn("jordan-apple-token");
    const meeting = await consentedMeeting(test.server, alex);
    const slot = UploadSlotView.parse(
      (await test.server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers: alex })).json(),
    );
    test.audioStore.receive(slot, recording);

    const jordansSlot = await test.server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers: jordan });
    const jordansConfirm = await test.server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers: jordan });
    const jordansDiscard = await test.server.inject({
      method: "POST",
      url: `/meetings/${meeting.id}/discard-recording`,
      headers: jordan,
      payload: { slotNumber: slot.slotNumber },
    });

    expect(jordansSlot.statusCode).toBe(403);
    expect(jordansSlot.json()).toEqual({ error: "not-recording-member" });
    expect(jordansConfirm.statusCode).toBe(403);
    expect(jordansConfirm.json()).toEqual({ error: "not-recording-member" });
    expect(jordansDiscard.statusCode).toBe(403);
    expect(jordansDiscard.json()).toEqual({ error: "not-recording-member" });
    expect((await test.meetingsRepository.find(alexAndJordan.id, meeting.id))?.status).toBe("in-progress");
  });

  it("returns 409 audio-not-uploaded before the audio reaches the Audio store", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    const meeting = await consentedMeeting(server, headers);

    const response = await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "audio-not-uploaded" });
  });

  it("returns 422 audio-too-large for audio over the cap", async () => {
    const { server, headers, audioStore } = await alexAndSamSignedIn();
    const meeting = await consentedMeeting(server, headers);
    const slot = UploadSlotView.parse(
      (await server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers })).json(),
    );
    audioStore.receiveOfSize(slot, MAX_AUDIO_BYTES + 1);

    const response = await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({ error: "audio-too-large" });
  });

  it("deletes the audio with the Household", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await uploadedMeeting(test);

    await test.server.inject({ method: "DELETE", url: "/household", headers: test.headers });

    expect(test.audioStore.uploadOf({ householdId: test.householdId, meetingId: meeting.id })).toBeUndefined();
  });
});

describe("POST /meetings/:id/end", () => {
  const ending = ({ server, headers }: Awaited<ReturnType<typeof alexAndSamSignedIn>>, id: string) =>
    server.inject({ method: "POST", url: `/meetings/${id}/end`, headers });

  it("ends a Meeting nobody recorded, answers the same again, and lets the next one start", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await startedMeeting(test.server, test.headers);

    const ended = await ending(test, meeting.id);
    const again = await ending(test, meeting.id);
    const next = await test.server.inject({ method: "POST", url: "/meetings", headers: test.headers });

    expect(ended.statusCode).toBe(200);
    expect(MeetingView.parse(ended.json())).toMatchObject({ id: meeting.id, status: "ended" });
    expect(again.json()).toEqual(ended.json());
    expect(next.statusCode).toBe(201);
  });

  it("returns 409 recording-under-way while the Meeting's upload slot is open", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await uploadedMeeting(test);

    const response = await ending(test, meeting.id);

    expect([response.statusCode, response.json()]).toEqual([409, { error: "recording-under-way" }]);
  });

  it("takes the word of the phone holding the Meeting that its open slot is unused, named by a slot number", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    const onPhone = { ...headers, "lovekeep-phone-id": phone };
    const { id } = await startedMeeting(server, onPhone);
    await server.inject({ method: "PUT", url: `/meetings/${id}/consent`, headers: onPhone });
    await server.inject({ method: "POST", url: `/meetings/${id}/upload-slot`, headers: onPhone });
    const endSaying = (unusedSlotNumber: unknown) =>
      server.inject({ method: "POST", url: `/meetings/${id}/end`, headers: onPhone, payload: { unusedSlotNumber } });

    for (const invalid of ["1", -1, 0.5, 2 ** 31]) expect((await endSaying(invalid)).statusCode).toBe(400);
    for (const wrong of [0, 2 ** 31 - 1]) expect((await endSaying(wrong)).statusCode).toBe(409);
    expect((await endSaying(1)).statusCode).toBe(200);
  });

  it("returns 409 meeting-not-in-progress for a Meeting already uploaded", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await startedMeeting(test.server, test.headers);
    await storeUploaded(test.meetingsRepository, { householdId: test.householdId, id: meeting.id });

    const response = await ending(test, meeting.id);

    expect([response.statusCode, response.json()]).toEqual([409, { error: "meeting-not-in-progress" }]);
  });

  it("returns 404 for a Meeting that isn't the Household's, and 400 for an id that isn't a Meeting's", async () => {
    const test = await alexAndSamSignedIn();

    expect((await ending(test, "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d")).statusCode).toBe(404);
    expect((await ending(test, "not-an-id")).statusCode).toBe(400);
  });

  it("returns 404 household-not-set-up before setup", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");

    const response = await server.inject({ method: "POST", url: "/meetings/7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d/end", headers });

    expect([response.statusCode, response.json()]).toEqual([404, { error: "household-not-set-up" }]);
  });
});

describe("POST /meetings/:id/discard-recording", () => {
  const discarding = ({ server, headers }: Awaited<ReturnType<typeof alexAndSamSignedIn>>, id: string, payload: object) =>
    server.inject({ method: "POST", url: `/meetings/${id}/discard-recording`, headers, payload });

  it("ends the Meeting whose upload slot it names, and no other slot's", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await uploadedMeeting(test);

    const refused = await discarding(test, meeting.id, { slotNumber: 0 });
    const discarded = await discarding(test, meeting.id, { slotNumber: 1 });

    expect([refused.statusCode, refused.json()]).toEqual([409, { error: "upload-slot-changed" }]);
    expect(discarded.statusCode).toBe(200);
    expect(MeetingView.parse(discarded.json())).toMatchObject({ id: meeting.id, status: "ended" });
  });

  it("returns 400 without a slot number, and 404 for a Meeting that isn't the Household's", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await uploadedMeeting(test);

    for (const payload of [{}, { slotNumber: -1 }]) expect((await discarding(test, meeting.id, payload)).statusCode).toBe(400);
    expect((await discarding(test, "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", { slotNumber: 1 })).statusCode).toBe(404);
  });
});

describe("POST /meetings/:id/retry", () => {
  const failedMeeting = async (test: Awaited<ReturnType<typeof alexAndSamSignedIn>>, reason: ProcessingFailureReason) => {
    const meeting = await uploadedMeeting(test);
    await test.server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers: test.headers });
    await test.meetingsRepository.startProcessing(test.householdId, meeting.id, lease);
    await test.meetingsRepository.endProcessing(test.householdId, meeting.id, lease, { status: "failed", reason });
    return meeting;
  };

  it("shows a failed Meeting's reason, then retries it as uploaded with none", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await failedMeeting(test, "transcription-unavailable");

    const before = await test.server.inject({ method: "GET", url: `/meetings/${meeting.id}`, headers: test.headers });
    const retried = await test.server.inject({ method: "POST", url: `/meetings/${meeting.id}/retry`, headers: test.headers });

    expect(MeetingView.parse(before.json())).toMatchObject({ status: "failed", failureReason: "transcription-unavailable" });
    expect(retried.statusCode).toBe(200);
    expect(MeetingView.parse(retried.json())).toMatchObject({ id: meeting.id, status: "uploaded", failureReason: null });
  });

  it("returns 409 audio-gone for a Meeting that failed without its audio", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await failedMeeting(test, "audio-missing");

    const response = await test.server.inject({ method: "POST", url: `/meetings/${meeting.id}/retry`, headers: test.headers });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "audio-gone" });
  });

  it("returns 409 too-many-attempts once processing was attempted as many times as it may be", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await failedMeeting(test, "transcription-unavailable");
    let attempt = processingLease(lease.until);
    for (let claims = 1; claims < MAX_PROCESSING_ATTEMPTS; claims += 1) {
      await test.server.inject({ method: "POST", url: `/meetings/${meeting.id}/retry`, headers: test.headers });
      await test.meetingsRepository.startProcessing(test.householdId, meeting.id, attempt);
      await test.meetingsRepository.endProcessing(test.householdId, meeting.id, attempt, {
        status: "failed",
        reason: "transcription-unavailable",
      });
      attempt = processingLease(attempt.until);
    }

    const response = await test.server.inject({ method: "POST", url: `/meetings/${meeting.id}/retry`, headers: test.headers });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "too-many-attempts" });
  });

  it("returns 402 no-entitlement once a later Meeting spent the Household's free one", async () => {
    const test = await alexAndSamSignedIn();
    const meeting = await failedMeeting(test, "transcription-unavailable");
    const later = await uploadedMeeting(test);
    await test.server.inject({ method: "PUT", url: `/meetings/${later.id}/upload`, headers: test.headers });
    const laterLease = processingLease(lease.until);
    await test.meetingsRepository.startProcessing(test.householdId, later.id, laterLease);
    await test.meetingsRepository.endProcessing(test.householdId, later.id, laterLease, { status: "summarized" });

    const response = await test.server.inject({ method: "POST", url: `/meetings/${meeting.id}/retry`, headers: test.headers });

    expect(response.statusCode).toBe(402);
    expect(response.json()).toEqual({ error: "no-entitlement" });
  });

  it("returns 409 meeting-not-failed for a Meeting still in progress", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    const meeting = await consentedMeeting(server, headers);

    const response = await server.inject({ method: "POST", url: `/meetings/${meeting.id}/retry`, headers });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "meeting-not-failed" });
  });

  it("returns 404 meeting-not-found for a Meeting that isn't stored, and 400 for an id that isn't one", async () => {
    const { server, headers } = await alexAndSamSignedIn();

    const missing = await server.inject({ method: "POST", url: `/meetings/${randomUUID()}/retry`, headers });
    const malformed = await server.inject({ method: "POST", url: "/meetings/not-an-id/retry", headers });

    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: "meeting-not-found" });
    expect(malformed.statusCode).toBe(400);
  });
});

describe("the Meeting Schedule and Meetings in deletion and export", () => {
  it("exports the schedule and Meetings, with their Consent", async () => {
    const { server, headers } = await alexAndSamSignedIn();
    await server.inject({ method: "PUT", url: "/meeting-schedule", headers, payload: everyOtherTuesday });
    const meeting = MeetingView.parse((await server.inject({ method: "POST", url: "/meetings", headers })).json());
    await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/consent`, headers });

    const exported = HouseholdExport.parse(
      (await server.inject({ method: "GET", url: "/household/export", headers })).json(),
    );

    expect(exported.sections.meetingSchedule).toMatchObject({
      cadence: everyOtherTuesday.cadence,
      time: "19:00",
      firstOn: "2026-11-03",
      invite: { timeZone: "America/New_York" },
    });
    expect(exported.sections.meetings).toEqual([
      {
        id: meeting.id,
        status: "in-progress",
        startedAt: now.toISOString(),
        consent: {
          givenAt: now.toISOString(),
          recordingMemberId: exported.household.members[0]?.id,
          members: exported.household.members.map(({ id, name }) => ({ id, name })),
        },
        failureReason: null,
      },
    ]);
  });

  it("deletes them with the Household, and takes the Meetings off both calendars", async () => {
    const test = await alexAndSamSignedIn();
    const { server, headers, householdId, calendars } = test;
    await server.inject({ method: "PUT", url: "/meeting-schedule", headers, payload: everyOtherTuesday });
    await server.inject({ method: "POST", url: "/meetings", headers });

    const deleted = await server.inject({ method: "DELETE", url: "/household", headers });

    expect(deleted.statusCode).toBe(204);
    expect(await test.meetingSchedulesRepository.find(householdId)).toBeUndefined();
    expect(await test.meetingsRepository.allFor(householdId)).toEqual([]);
    await vi.waitFor(() => expect(calendars.calendarOf("sam@example.com")).toEqual([]));
    expect(calendars.calendarOf("alex@example.com")).toEqual([]);
  });
});

describe("reminders in deletion and export", () => {
  const scheduleMeetingReminder = async (test: Awaited<ReturnType<typeof alexAndSamSignedIn>>) => {
    const household = await test.householdsRepository.findByIdentity({ provider: "apple", subject: "apple-alex" });
    if (!household) throw new Error("Alex's Household wasn't set up");
    const scheduled = await test.reminders.schedule(household, {
      key: "meeting-soon:2026-11-03",
      for: { kind: "household" },
      dueAt: new Date("2026-11-03T23:00:00.000Z"),
      notification: { title: "Lovekeep", body: "Your meeting starts in an hour." },
    });
    expect(scheduled).toEqual({ ok: true, value: undefined });
    return household;
  };

  it("exports the Household's reminders", async () => {
    const test = await alexAndSamSignedIn();
    const household = await scheduleMeetingReminder(test);

    const exported = HouseholdExport.parse(
      (await test.server.inject({ method: "GET", url: "/household/export", headers: test.headers })).json(),
    );

    expect(exported.sections.reminders).toEqual([
      {
        key: "meeting-soon:2026-11-03",
        memberIds: household.members.map((member) => member.id),
        dueAt: "2026-11-03T23:00:00.000Z",
        title: "Lovekeep",
        body: "Your meeting starts in an hour.",
      },
    ]);
  });

  it("deletes them with the Household", async () => {
    const test = await alexAndSamSignedIn();
    await scheduleMeetingReminder(test);
    expect(await test.remindersRepository.allFor(test.householdId)).toHaveLength(1);

    const deleted = await test.server.inject({ method: "DELETE", url: "/household", headers: test.headers });

    expect(deleted.statusCode).toBe(204);
    expect(await test.remindersRepository.allFor(test.householdId)).toEqual([]);
  });
});

const momsBirthday = { kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 } as const;
const wedding = { kind: "anniversary", title: "Wedding", month: 6, day: 12, leadTimeDays: 14, year: 2019 } as const;

it("exports the ActionItems a Household added by hand and those done and the owners chosen, and deletes them with the Household", async () => {
  const { server, headers, householdId, householdsRepository, actionItemsRepository } = await alexAndSamSignedIn();
  const memberId = (await householdsRepository.findById(householdId))?.members[1]?.id;
  if (!memberId) throw new Error("Sam wasn't set up");
  const chosen = { id: aMeetingsActionItemId, memberId };
  await actionItemsRepository.add(householdId, { actionItem: bookTheCabin, openAddedByHandAtMost: 1, addedByHandAtMost: 1 });
  await actionItemsRepository.markDone(householdId, { id: bookTheCabin.id, doneAt: now }, "added-by-hand");
  await actionItemsRepository.chooseOwner(householdId, chosen);

  const exported = await server.inject({ method: "GET", url: "/household/export", headers });
  expect(HouseholdExport.parse(exported.json()).sections["actionItems"]).toEqual({
    addedByHand: [expect.objectContaining({ id: bookTheCabin.id, text: "Book the cabin" })],
    done: [{ id: bookTheCabin.id, doneAt: now.toISOString() }],
    chosenOwners: [chosen],
  });

  const deleted = await server.inject({ method: "DELETE", url: "/household", headers });
  expect(deleted.statusCode).toBe(204);
  expect(await actionItemsRepository.addedByHand(householdId)).toEqual([]);
  expect(await actionItemsRepository.completions(householdId)).toEqual([]);
  expect(await actionItemsRepository.chosenOwners(householdId)).toEqual([]);
});

const addImportantDate = async (
  server: TestServer,
  headers: { readonly authorization: string },
  payload: object,
) => {
  const added = await server.inject({ method: "POST", url: "/important-dates", headers, payload });
  return ImportantDateView.parse(added.json());
};

describe("/action-items", () => {
  const setUpWithMembers = async (test: ReturnType<typeof makeTestServer>, token: string, household?: typeof jordanAndRiley) => {
    const headers = await test.signIn(token);
    const [you, partner] = await setUp(test.server, headers, household);
    if (!you || !partner) throw new Error("The Household wasn't set up");
    return { headers, you: you.id, partner: partner.id };
  };
  const callTheInsurer = (owner: MemberId) => ({ text: "Call the insurer", owner, dueOn: "2026-12-01" });
  const listed = async (server: TestServer, headers: { readonly authorization: string }) =>
    ActionItemList.parse((await server.inject({ method: "GET", url: "/action-items", headers })).json()).actionItems;
  const someId = "4e000000-0000-4000-8000-000000000001";

  it("adds an ActionItem by hand, marks it done and reopens it", async () => {
    const test = makeTestServer();
    const { headers, partner } = await setUpWithMembers(test, "alex-apple-token");

    const added = await test.server.inject({ method: "POST", url: "/action-items", headers, payload: callTheInsurer(partner) });
    const actionItem = ListedActionItemView.parse(added.json());
    expect(added.statusCode).toBe(201);
    expect(actionItem).toEqual({
      ...callTheInsurer(partner),
      id: expect.any(String),
      owner: { kind: "member", memberId: partner },
      addedByHand: true,
    });
    expect(await listed(test.server, headers)).toEqual([actionItem]);

    const done = await test.server.inject({ method: "PUT", url: `/action-items/${actionItem.id}/done`, headers });
    expect(done.statusCode).toBe(204);
    expect(await listed(test.server, headers)).toEqual([]);

    const reopened = await test.server.inject({ method: "DELETE", url: `/action-items/${actionItem.id}/done`, headers });
    expect(reopened.statusCode).toBe(204);
    expect(await listed(test.server, headers)).toEqual([actionItem]);
  });

  it("edits and deletes an ActionItem added by hand", async () => {
    const test = makeTestServer();
    const { headers, you, partner } = await setUpWithMembers(test, "alex-apple-token");
    const added = await test.server.inject({ method: "POST", url: "/action-items", headers, payload: callTheInsurer(partner) });
    const url = `/action-items/${ListedActionItemView.parse(added.json()).id}`;

    const edited = await test.server.inject({
      method: "PUT",
      url,
      headers,
      payload: { text: "Call the bank", owner: you, dueOn: null },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toEqual({
      ...ListedActionItemView.parse(added.json()),
      text: "Call the bank",
      owner: { kind: "member", memberId: you },
      dueOn: null,
    });
    expect(await listed(test.server, headers)).toEqual([edited.json()]);

    const removed = await test.server.inject({ method: "DELETE", url, headers });
    expect(removed.statusCode).toBe(204);
    expect(await listed(test.server, headers)).toEqual([]);
  });

  it("returns 409 action-item-from-a-meeting for an edit or delete of a Meeting's ActionItem", async () => {
    const test = await alexAndSamSignedIn();
    const { summary } = await summarizedMeeting(test);
    const url = `/action-items/${summary.actionItems[0]?.id}`;

    const edited = await test.server.inject({
      method: "PUT",
      url,
      headers: test.headers,
      payload: { text: "Call the insurer", owner: someId, dueOn: null },
    });
    const removed = await test.server.inject({ method: "DELETE", url, headers: test.headers });

    for (const response of [edited, removed]) {
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({ error: "action-item-from-a-meeting" });
    }
    expect((await listed(test.server, test.headers)).map(({ text }) => text)).toEqual(summary.actionItems.map(({ text }) => text));
  });

  it("gives a Meeting's ActionItem to a Member, shown in the list and in the Meeting's Summary", async () => {
    const test = await alexAndSamSignedIn();
    const { meeting, summary } = await summarizedMeeting(test);
    const [cabin, daycare] = summary.actionItems;
    const sam = (await test.householdsRepository.findById(test.householdId))?.members[1];
    if (!cabin || !daycare || !sam) throw new Error("The Meeting wasn't summarized for Alex and Sam");

    const chosen = await test.server.inject({
      method: "PUT",
      url: `/action-items/${cabin.id}/owner`,
      headers: test.headers,
      payload: { owner: sam.id },
    });

    expect(chosen.statusCode).toBe(204);
    const cabinForSam = { ...cabin, owner: { kind: "member", memberId: sam.id } };
    expect(await listed(test.server, test.headers)).toEqual([
      { ...cabinForSam, addedByHand: false },
      { ...daycare, addedByHand: false },
    ]);
    const shown = await test.server.inject({ method: "GET", url: `/meetings/${meeting.id}/summary`, headers: test.headers });
    expect(SummaryView.parse(shown.json()).actionItems).toEqual([cabinForSam, daycare]);
  });

  it("returns 422 for a Meeting's ActionItem given to someone outside the Household", async () => {
    const test = await alexAndSamSignedIn();
    const { summary } = await summarizedMeeting(test);

    const chosen = await test.server.inject({
      method: "PUT",
      url: `/action-items/${summary.actionItems[0]?.id}/owner`,
      headers: test.headers,
      payload: { owner: someId },
    });

    expect(chosen.statusCode).toBe(422);
    expect(chosen.json()).toEqual({ error: "member-not-in-household" });
  });

  it("returns 409 action-item-added-by-hand for choosing the owner of one added by hand", async () => {
    const test = makeTestServer();
    const { headers, you, partner } = await setUpWithMembers(test, "alex-apple-token");
    const added = await test.server.inject({ method: "POST", url: "/action-items", headers, payload: callTheInsurer(partner) });
    const actionItem = ListedActionItemView.parse(added.json());

    const chosen = await test.server.inject({
      method: "PUT",
      url: `/action-items/${actionItem.id}/owner`,
      headers,
      payload: { owner: you },
    });

    expect(chosen.statusCode).toBe(409);
    expect(chosen.json()).toEqual({ error: "action-item-added-by-hand" });
    expect(await listed(test.server, headers)).toEqual([actionItem]);
  });

  it("answers choosing the owner of another Household's ActionItem as it does one that doesn't exist", async () => {
    const test = await alexAndSamSignedIn();
    const { summary } = await summarizedMeeting(test);
    const before = await listed(test.server, test.headers);
    const jordan = await setUpWithMembers(test, "jordan-apple-token", jordanAndRiley);

    for (const id of [summary.actionItems[0]?.id, someId]) {
      const chosen = await test.server.inject({
        method: "PUT",
        url: `/action-items/${id}/owner`,
        headers: jordan.headers,
        payload: { owner: jordan.you },
      });
      expect(chosen.statusCode).toBe(404);
      expect(chosen.json()).toEqual({ error: "action-item-not-found" });
    }
    expect(await listed(test.server, test.headers)).toEqual(before);
  });

  it("returns 401 for choosing an owner without a Session", async () => {
    const { server } = makeTestServer();

    const chosen = await server.inject({ method: "PUT", url: `/action-items/${someId}/owner`, payload: { owner: someId } });

    expect(chosen.statusCode).toBe(401);
    expect(chosen.json()).toEqual({ error: "not-signed-in" });
  });

  it("answers an edit or delete of another Household's ActionItem as it does one that doesn't exist", async () => {
    const test = makeTestServer();
    const alex = await setUpWithMembers(test, "alex-apple-token");
    const jordan = await setUpWithMembers(test, "jordan-apple-token", jordanAndRiley);
    const added = await test.server.inject({
      method: "POST",
      url: "/action-items",
      headers: jordan.headers,
      payload: callTheInsurer(jordan.you),
    });
    const jordans = ListedActionItemView.parse(added.json());

    for (const id of [jordans.id, someId]) {
      for (const owner of [alex.you, jordan.you]) {
        const edited = await test.server.inject({
          method: "PUT",
          url: `/action-items/${id}`,
          headers: alex.headers,
          payload: callTheInsurer(owner),
        });
        expect(edited.statusCode).toBe(404);
        expect(edited.json()).toEqual({ error: "action-item-not-found" });
      }
      const removed = await test.server.inject({ method: "DELETE", url: `/action-items/${id}`, headers: alex.headers });
      expect(removed.statusCode).toBe(404);
      expect(removed.json()).toEqual({ error: "action-item-not-found" });
    }
    expect(await listed(test.server, jordan.headers)).toEqual([jordans]);
  });

  it("returns 422 for an edit that gives an ActionItem to someone outside the Household", async () => {
    const test = makeTestServer();
    const { headers, you } = await setUpWithMembers(test, "alex-apple-token");
    const added = await test.server.inject({ method: "POST", url: "/action-items", headers, payload: callTheInsurer(you) });
    const actionItem = ListedActionItemView.parse(added.json());

    const edited = await test.server.inject({
      method: "PUT",
      url: `/action-items/${actionItem.id}`,
      headers,
      payload: { text: "Call the bank", owner: someId, dueOn: null },
    });

    expect(edited.statusCode).toBe(422);
    expect(edited.json()).toEqual({ error: "member-not-in-household" });
    expect(await listed(test.server, headers)).toEqual([actionItem]);
  });

  it("never shows, marks done or reopens another Household's ActionItem, nor gives one to its Members", async () => {
    const test = makeTestServer();
    const alex = await setUpWithMembers(test, "alex-apple-token");
    const jordan = await setUpWithMembers(test, "jordan-apple-token", jordanAndRiley);
    const add = (headers: { readonly authorization: string }, owner: MemberId) =>
      test.server.inject({ method: "POST", url: "/action-items", headers, payload: callTheInsurer(owner) });
    const jordans = ListedActionItemView.parse((await add(jordan.headers, jordan.you)).json());

    const done = await test.server.inject({ method: "PUT", url: `/action-items/${jordans.id}/done`, headers: alex.headers });
    const reopened = await test.server.inject({ method: "DELETE", url: `/action-items/${jordans.id}/done`, headers: alex.headers });
    const givenAway = await add(alex.headers, jordan.you);

    expect(done.statusCode).toBe(404);
    expect(done.json()).toEqual({ error: "action-item-not-found" });
    expect(reopened.statusCode).toBe(404);
    expect(reopened.json()).toEqual({ error: "action-item-not-found" });
    expect(givenAway.statusCode).toBe(422);
    expect(givenAway.json()).toEqual({ error: "member-not-in-household" });
    expect(await listed(test.server, alex.headers)).toEqual([]);
    expect(await listed(test.server, jordan.headers)).toEqual([jordans]);
  });

  it.each([
    ["GET", "/action-items", undefined],
    ["POST", "/action-items", { text: "Call the insurer", owner: someId, dueOn: null }],
    ["PUT", `/action-items/${someId}`, { text: "Call the insurer", owner: someId, dueOn: null }],
    ["DELETE", `/action-items/${someId}`, undefined],
    ["PUT", `/action-items/${someId}/owner`, { owner: someId }],
    ["PUT", `/action-items/${someId}/done`, undefined],
    ["DELETE", `/action-items/${someId}/done`, undefined],
  ] as const)("%s %s returns 404 household-not-set-up before setup", async (method, url, payload) => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");

    const response = await server.inject({ method, url, headers, ...(payload ? { payload } : {}) });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it.each([
    ["POST", "/action-items", { text: " ", owner: someId, dueOn: null }],
    ["POST", "/action-items", { text: "Call the insurer", owner: someId, dueOn: "tomorrow" }],
    ["PUT", `/action-items/${someId}`, { text: " ", owner: someId, dueOn: null }],
    ["PUT", `/action-items/${someId}`, { text: "Call the insurer" }],
    ["PUT", "/action-items/not-an-id", { text: "Call the insurer", owner: someId, dueOn: null }],
    ["DELETE", "/action-items/not-an-id", undefined],
    ["PUT", "/action-items/not-an-id/owner", { owner: someId }],
    ["PUT", `/action-items/${someId}/owner`, { owner: "Sam" }],
    ["PUT", `/action-items/${someId}/owner`, { owner: null }],
    ["PUT", `/action-items/${someId}/owner`, { owner: someId, householdId: someId }],
    ["PUT", "/action-items/not-an-id/done", undefined],
    ["DELETE", "/action-items/not-an-id/done", undefined],
  ] as const)("%s %s returns 400 for a malformed request", async (method, url, payload) => {
    const { server, headers } = await alexAndSamSignedIn();

    const response = await server.inject({ method, url, headers, ...(payload ? { payload } : {}) });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("/important-dates", () => {
  const titlesOf = async (server: TestServer, headers: { readonly authorization: string }) => {
    const response = await server.inject({ method: "GET", url: "/important-dates", headers });
    return ImportantDateList.parse(response.json()).importantDates.map(({ title }) => title);
  };

  it("adds, edits and deletes the Household's dates", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);

    const added = await server.inject({
      method: "POST",
      url: "/important-dates",
      headers,
      payload: momsBirthday,
    });
    const anniversary = await addImportantDate(server, headers, wedding);
    expect(added.statusCode).toBe(201);
    expect(added.json()).toEqual({ id: expect.any(String), ...momsBirthday });

    const edited = await server.inject({
      method: "PUT",
      url: `/important-dates/${anniversary.id}`,
      headers,
      payload: { ...wedding, title: "Our wedding" },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toEqual({ ...anniversary, title: "Our wedding" });

    const removed = await server.inject({
      method: "DELETE",
      url: `/important-dates/${ImportantDateView.parse(added.json()).id}`,
      headers,
    });
    expect(removed.statusCode).toBe(204);
    expect(await titlesOf(server, headers)).toEqual(["Our wedding"]);
  });

  it("gives a date added without a lead time two weeks", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);

    const added = await addImportantDate(server, headers, { kind: "birthday", title: "Mom", month: 3, day: 3 });

    expect(added.leadTimeDays).toBe(14);
  });

  it("never edits or deletes another Household's date", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    await setUp(server, alex);
    await setUp(server, jordan, jordanAndRiley);
    const jordans = await addImportantDate(server, jordan, momsBirthday);

    const edited = await server.inject({
      method: "PUT",
      url: `/important-dates/${jordans.id}`,
      headers: alex,
      payload: wedding,
    });
    const removed = await server.inject({
      method: "DELETE",
      url: `/important-dates/${jordans.id}`,
      headers: alex,
    });

    expect(edited.statusCode).toBe(404);
    expect(edited.json()).toEqual({ error: "important-date-not-found" });
    expect(removed.statusCode).toBe(404);
    expect(await titlesOf(server, alex)).toEqual([]);
    expect(await titlesOf(server, jordan)).toEqual(["Mom"]);
  });

  it("reminds the Household at 9:00 in its new time zone after it moves", async () => {
    const { server, headers, householdId, remindersRepository } = await alexAndSamSignedIn();
    await addImportantDate(server, headers, momsBirthday);

    await server.inject({ method: "PATCH", url: "/household", headers, payload: { members: [], timeZone: "Europe/London" } });

    expect((await remindersRepository.allFor(householdId)).map(({ dueAt }) => dueAt.toISOString())).toEqual([
      "2027-02-17T09:00:00.000Z",
      "2027-03-03T09:00:00.000Z",
      "2028-02-18T09:00:00.000Z",
      "2028-03-03T09:00:00.000Z",
    ]);
  });

  it("exports the Household's dates and deletes them with the Household", async () => {
    const { server, headers, householdId, importantDatesRepository } = await alexAndSamSignedIn();
    const mom = await addImportantDate(server, headers, momsBirthday);

    const exported = await server.inject({ method: "GET", url: "/household/export", headers });
    expect(HouseholdExport.parse(exported.json()).sections["importantDates"]).toEqual([
      { ...mom, addedAt: now.toISOString() },
    ]);

    const deleted = await server.inject({ method: "DELETE", url: "/household", headers });
    expect(deleted.statusCode).toBe(204);
    expect(await importantDatesRepository.importantDatesOf(householdId)).toEqual([]);
  });

  it("returns 409 once the Household keeps as many dates as Lovekeep allows", async () => {
    const { server, headers, householdId, importantDatesRepository } = await alexAndSamSignedIn();
    for (let i = 0; i < MAX_IMPORTANT_DATES; i++) {
      await importantDatesRepository.add(householdId, {
        importantDate: {
          ...momsBirthday,
          id: ImportantDateId.parse(`00000000-0000-4000-9000-${String(i).padStart(12, "0")}`),
          addedAt: now,
        },
        householdHoldsAtMost: MAX_IMPORTANT_DATES,
      });
    }

    const response = await server.inject({
      method: "POST",
      url: "/important-dates",
      headers,
      payload: wedding,
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "too-many-important-dates" });
  });

  it.each([
    ["GET", "/important-dates", undefined],
    ["POST", "/important-dates", momsBirthday],
    ["PUT", "/important-dates/1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9", momsBirthday],
    ["DELETE", "/important-dates/1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9", undefined],
  ] as const)("%s %s returns 404 household-not-set-up before setup", async (method, url, payload) => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method,
      url,
      headers: await signIn("alex-apple-token"),
      ...(payload ? { payload } : {}),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it.each([
    ["POST", "/important-dates", { ...momsBirthday, day: 31, month: 4 }],
    ["POST", "/important-dates", { kind: "custom", title: "Moved in", month: 1, day: 9, leadTimeDays: 14 }],
    ["POST", "/important-dates", { ...momsBirthday, title: "Mom\u202E" }],
    ["POST", "/important-dates", { ...momsBirthday, leadTimeDays: 10 }],
    ["PUT", "/important-dates/1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9", { kind: "birthday", title: "Mom", month: 3, day: 3 }],
    ["PUT", "/important-dates/not-an-id", momsBirthday],
    ["PUT", "/important-dates/1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9", { title: "Mom" }],
    ["DELETE", "/important-dates/not-an-id", undefined],
  ] as const)("%s %s returns 400 for a malformed request", async (method, url, payload) => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await setUp(server, headers);

    const response = await server.inject({ method, url, headers, ...(payload ? { payload } : {}) });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("/device-tokens", () => {
  const alexsPhone = DeviceToken.parse("ExponentPushToken[alexs-phone]");
  const alexId = async (test: Awaited<ReturnType<typeof alexAndSamSignedIn>>) => {
    const household = await test.householdsRepository.findByIdentity({ provider: "apple", subject: "apple-alex" });
    const [alex] = household?.members ?? [];
    if (!alex) throw new Error("Alex's Household wasn't set up");
    return alex.id;
  };
  const register = (test: Awaited<ReturnType<typeof alexAndSamSignedIn>>, token: string) =>
    test.server.inject({ method: "POST", url: "/device-tokens", headers: test.headers, payload: { token } });
  const unregister = (test: Awaited<ReturnType<typeof alexAndSamSignedIn>>, token: string) =>
    test.server.inject({ method: "POST", url: "/device-tokens/unregister", headers: test.headers, payload: { token } });

  it("registers the signed-in Member's device, which the export then lists without its token", async () => {
    const test = await alexAndSamSignedIn();

    const registered = await register(test, alexsPhone);

    expect(registered.statusCode).toBe(204);
    expect(await tokensOf(test.deviceTokensRepository, await alexId(test))).toEqual([alexsPhone]);
    const exported = await test.server.inject({ method: "GET", url: "/household/export", headers: test.headers });
    expect(HouseholdExport.parse(exported.json()).sections["devices"]).toEqual([
      { registeredAt: now.toISOString() },
    ]);
  });

  it("unregisters it", async () => {
    const test = await alexAndSamSignedIn();
    await register(test, alexsPhone);

    const unregistered = await unregister(test, alexsPhone);

    expect(unregistered.statusCode).toBe(204);
    expect(await tokensOf(test.deviceTokensRepository, await alexId(test))).toEqual([]);
  });

  it("unregisters the longest token it registers", async () => {
    const test = await alexAndSamSignedIn();
    const longest = DeviceToken.parse(`ExponentPushToken[${"a".repeat(256)}]`);
    expect((await register(test, longest)).statusCode).toBe(204);
    expect(await tokensOf(test.deviceTokensRepository, await alexId(test))).toEqual([longest]);

    expect((await unregister(test, longest)).statusCode).toBe(204);
    expect(await tokensOf(test.deviceTokensRepository, await alexId(test))).toEqual([]);
  });

  it.each(["fcm-device-token", "ExponentPushToken[has space]"])("refuses a token of %j, which Expo doesn't issue", async (token) => {
    const test = await alexAndSamSignedIn();

    const registered = await register(test, token);
    const unregistered = await unregister(test, token);

    expect(registered.statusCode).toBe(400);
    expect(unregistered.statusCode).toBe(400);
  });

  it("deletes the devices with the Household", async () => {
    const test = await alexAndSamSignedIn();
    await register(test, alexsPhone);
    const memberId = await alexId(test);

    await test.server.inject({ method: "DELETE", url: "/household", headers: test.headers });

    expect(await tokensOf(test.deviceTokensRepository, memberId)).toEqual([]);
  });

  it("registers nothing before the Household is set up", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");

    const registered = await server.inject({ method: "POST", url: "/device-tokens", headers, payload: { token: alexsPhone } });
    const unregistered = await server.inject({
      method: "POST",
      url: "/device-tokens/unregister",
      headers,
      payload: { token: alexsPhone },
    });

    expect(registered.statusCode).toBe(404);
    expect(registered.json()).toEqual({ error: "household-not-set-up" });
    expect(unregistered.statusCode).toBe(404);
    expect(unregistered.json()).toEqual({ error: "household-not-set-up" });
  });
});
