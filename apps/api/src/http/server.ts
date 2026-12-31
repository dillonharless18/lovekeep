import {
  ActionItemId,
  ActionItemOwnerChoice,
  ActionItemList,
  AgendaView,
  DeviceRegistration,
  EXPORTS_PER_MINUTE,
  HouseholdChanges,
  HOUSEHOLD_EDITS_PER_MINUTE,
  HOUSEHOLD_INVITE_REFUSAL_STATUSES,
  HOUSEHOLD_REFUSAL_STATUSES,
  HOUSEHOLD_INVITES_PER_HOUR,
  HouseholdExport,
  HouseholdInviteView,
  HouseholdSetup,
  HouseholdView,
  ImportantDateId,
  ImportantDateList,
  ImportantDateToAdd,
  ImportantDateView,
  JoinCodeToRedeem,
  JoinProgress,
  ListedActionItemView,
  LocalDate,
  LoveLanguagesChoice,
  MeetingScheduleSaved,
  MeetingScheduleSetting,
  MeetingScheduleView,
  MeetingId,
  MemberId,
  MeetingView,
  OccurrenceChange,
  PastMeetings,
  PastMeetingsQuery,
  PHONE_ID_HEADER,
  PhoneId,
  REDEEMS_PER_HOUR,
  SignInRequest,
  NewActionItem,
  NewHouseholdInvite,
  NewTopic,
  SignInResponse,
  SummaryView,
  Transcript,
  NewImportantDate,
  TopicChanges,
  TopicId,
  TopicInbox,
  TopicOrder,
  TopicView,
  MeetingEnd,
  RecordingDiscard,
  UploadSlotRequest,
  UploadSlotView,
  WaitingJoinId,
  WaitingToJoin,
  WAITING_JOIN_WITHDRAWALS_PER_HOUR,
  type ActionItemErrors,
  type HouseholdInviteErrors,
  type ImportantDateErrors,
  type TopicErrors,
  type MeetingErrors,
  type MeetingScheduleErrors,
  type SummaryLookupError,
} from "@lovekeep/shared";
import rateLimit, { normalizeIP } from "@fastify/rate-limit";
import Fastify, { type FastifyInstance, type FastifyPluginAsync, type FastifyRequest } from "fastify";
import { z } from "zod";
import type { ActionItems } from "../action-items/shell";
import type { Agenda } from "../agenda/shell";
import type { Devices } from "../devices/shell";
import type { HouseholdInvites } from "../households/household-invites-shell";
import type { Households } from "../households/shell";
import type { ImportantDates } from "../important-dates/shell";
import { errorNameOf } from "../logging/error-name";
import type { Meetings } from "../meetings/shell";
import { callerAddress, type CallerAddressSource } from "../request-limits/core";
import type { RequestLimits } from "../request-limits/shell";
import type { Scheduling } from "../scheduling/shell";
import type { Identity } from "../sessions/core";
import type { Sessions } from "../sessions/shell";
import type { Summaries } from "../summaries/shell";
import type { Topics } from "../topics/shell";
import { RequestLimitsUnavailable, storeCountingWith } from "./request-limits-store";

export type ServerDeps = {
  readonly sessions: Sessions;
  readonly households: Households;
  readonly householdInvites?: HouseholdInvites;
  readonly topics: Topics;
  readonly scheduling: Scheduling;
  readonly meetings: Meetings;
  readonly summaries: Summaries;
  readonly actionItems: ActionItems;
  readonly agenda: Agenda;
  readonly importantDates: ImportantDates;
  readonly devices: Devices;
  readonly requestLimits: RequestLimits;
};

const bearerToken = (authorization: string | undefined) =>
  authorization?.match(/^Bearer (\S+)$/)?.[1];

export const SIGN_IN_ATTEMPTS_PER_MINUTE = 10;
export const REQUESTS_PER_MINUTE = 120;
const REQUEST_TIMEOUT_MS = 30_000;
export const BODY_LIMIT_BYTES = 64 * 1024;

const TIMEOUT_CHECKS_PER_TIMEOUT = 10;

const redeemJoinCodeStatus = {
  ...HOUSEHOLD_INVITE_REFUSAL_STATUSES.redeem,
  "not-signed-in": 401,
} as const satisfies Readonly<Record<HouseholdInviteErrors["redeem"] | "not-signed-in", number>>;

const topicStatus: Readonly<Record<TopicErrors[keyof TopicErrors], number>> = {
  "household-not-set-up": 404,
  "topic-not-found": 404,
  "member-not-in-household": 422,
  "not-topic-author": 403,
  "topic-inbox-full": 409,
  "order-out-of-date": 409,
};

const MemberParams = z.object({ id: MemberId });

const WaitingJoinParams = z.object({ id: WaitingJoinId });

const TopicParams = z.object({ id: TopicId });

const setScheduleStatus: Readonly<Record<MeetingScheduleErrors["set"], number>> = {
  "household-not-set-up": 404,
  "too-far-ahead": 422,
};

const changeOccurrenceStatus: Readonly<Record<MeetingScheduleErrors["changeOccurrence"], number>> = {
  "household-not-set-up": 404,
  "no-meeting-schedule": 404,
  "not-an-occurrence": 422,
  "occurrence-over": 422,
  "move-to-past": 422,
  "too-far-ahead": 422,
  "too-many-changes": 422,
};

const OccurrenceParams = z.object({ occurrence: LocalDate });

const MeetingParams = z.object({ id: MeetingId });

const getMeetingStatus: Readonly<Record<MeetingErrors["get"], number>> = {
  "household-not-set-up": 404,
  "meeting-not-found": 404,
};

const listPastMeetingsStatus: Readonly<Record<MeetingErrors["listPast"], number>> = {
  "household-not-set-up": 404,
};

const summaryLookupStatus: Readonly<Record<SummaryLookupError, number>> = {
  "household-not-set-up": 404,
  "meeting-not-found": 404,
  "not-summarized": 409,
};

const recordConsentStatus: Readonly<Record<MeetingErrors["recordConsent"], number>> = {
  "on-partners-phone": 409,
  "on-your-other-phone": 409,
  "household-not-set-up": 404,
  "meeting-not-found": 404,
  "meeting-not-in-progress": 409,
};

const revealPrivateTopicsStatus: Readonly<Record<MeetingErrors["revealPrivateTopics"], number>> = {
  "household-not-set-up": 404,
  "meeting-not-found": 404,
  "meeting-not-in-progress": 409,
};

const endMeetingStatus: Readonly<Record<MeetingErrors["end"], number>> = {
  "household-not-set-up": 404,
  "meeting-not-found": 404,
  "meeting-not-in-progress": 409,
  "recording-under-way": 409,
};

const discardRecordingStatus: Readonly<Record<MeetingErrors["discardRecording"], number>> = {
  "household-not-set-up": 404,
  "meeting-not-found": 404,
  "consent-missing": 409,
  "not-recording-member": 403,
  "not-recording-phone": 403,
  "meeting-not-in-progress": 409,
  "upload-slot-changed": 409,
};

const startMeetingStatus: Readonly<Record<MeetingErrors["start"], number>> = {
  "on-partners-phone": 409,
  "on-your-other-phone": 409,
  "household-not-set-up": 404,
  "too-many-meetings-today": 429,
};

const requestUploadSlotStatus: Readonly<Record<MeetingErrors["requestUploadSlot"], number>> = {
  "household-not-set-up": 404,
  "meeting-not-found": 404,
  "consent-missing": 409,
  "not-recording-member": 403,
  "not-recording-phone": 403,
  "meeting-not-in-progress": 409,
  "recording-discarded": 409,
  "upload-slot-changed": 409,
  "too-many-meetings-today": 429,
  "no-entitlement": 402,
};

const retryProcessingStatus: Readonly<Record<MeetingErrors["retryProcessing"], number>> = {
  "household-not-set-up": 404,
  "meeting-not-found": 404,
  "meeting-not-failed": 409,
  "audio-gone": 409,
  "too-many-attempts": 409,
  "no-entitlement": 402,
};

const confirmUploadStatus: Readonly<Record<MeetingErrors["confirmUpload"], number>> = {
  "household-not-set-up": 404,
  "meeting-not-found": 404,
  "consent-missing": 409,
  "not-recording-member": 403,
  "not-recording-phone": 403,
  "audio-not-uploaded": 409,
  "recording-discarded": 409,
  "audio-too-large": 422,
  "no-entitlement": 402,
};

const importantDateStatus: Readonly<
  Record<ImportantDateErrors[keyof ImportantDateErrors], number>
> = {
  "household-not-set-up": 404,
  "important-date-not-found": 404,
  "too-many-important-dates": 409,
};

const actionItemStatus: Readonly<Record<ActionItemErrors[keyof ActionItemErrors], number>> = {
  "household-not-set-up": 404,
  "action-item-not-found": 404,
  "action-item-from-a-meeting": 409,
  "action-item-added-by-hand": 409,
  "member-not-in-household": 422,
  "too-many-action-items-added-by-hand": 409,
};

const ActionItemParams = z.object({ id: ActionItemId });

const ImportantDateParams = z.object({ id: ImportantDateId });

class RateLimited extends Error {}

const addressKeysFrom =
  (source: CallerAddressSource) =>
  (limit: string) =>
  ({ ip, headers }: FastifyRequest) =>
    `${limit}:${normalizeIP(callerAddress({ source, headers, addressWithoutHeader: ip }))}`;

const fastifyClientErrorStatusOf = (error: unknown): number | undefined => {
  const { code, statusCode } = error as { readonly code?: unknown; readonly statusCode?: unknown };
  const isFastifys = typeof code === "string" && code.startsWith("FST_");
  return isFastifys && typeof statusCode === "number" && statusCode >= 400 && statusCode < 500 ? statusCode : undefined;
};

const ABANDONED_BODY_STATUS = 400;

const clientErrorStatusOf = (error: unknown, request: FastifyRequest) =>
  error === request.raw.errored ? ABANDONED_BODY_STATUS : fastifyClientErrorStatusOf(error);

export const buildServer = (
  deps: ServerDeps,
  options: {
    readonly callerAddressSource: CallerAddressSource;
    readonly extraRoutes?: FastifyPluginAsync | undefined;
    readonly requestTimeoutMs?: number | undefined;
  },
) => {
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const { callerAddressSource } = options;
  const addressKey = addressKeysFrom(callerAddressSource);
  const server = Fastify({
    ...(callerAddressSource.kind === "trusted-proxies" ? { trustProxy: [...callerAddressSource.proxies] } : {}),
    bodyLimit: BODY_LIMIT_BYTES,
    requestTimeout: requestTimeoutMs,
    http: {
      requestTimeout: requestTimeoutMs,
      headersTimeout: requestTimeoutMs,
      connectionsCheckingInterval: Math.ceil(requestTimeoutMs / TIMEOUT_CHECKS_PER_TIMEOUT),
    },
  });

  server.setErrorHandler((error, request, reply) => {
    if (error instanceof RateLimited) return reply.code(429).send({ error: "rate-limited" });
    if (error instanceof RequestLimitsUnavailable) {
      console.error(`Request refused, its limit can't be counted: ${errorNameOf(error.failure)}`);
      return reply.code(500).send({ error: "internal" });
    }
    const status = clientErrorStatusOf(error, request);
    if (status !== undefined) return reply.code(status).send({ error: "invalid-request" });
    console.error(`Request failed: ${errorNameOf(error)}`);
    return reply.code(500).send({ error: "internal" });
  });

  server.get("/health", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return { ok: true };
  });

  if (options.extraRoutes) server.register(options.extraRoutes);

  server.register(rateLimit, {
    global: false,
    store: storeCountingWith(deps.requestLimits),
    errorResponseBuilder: () => new RateLimited(),
  });

  server.register(async (signIn) => {
    signIn.post(
      "/sessions",
      {
        config: {
          rateLimit: { max: SIGN_IN_ATTEMPTS_PER_MINUTE, timeWindow: "1 minute", keyGenerator: addressKey("sign-in") },
        },
      },
      async (request, reply) => {
        const body = SignInRequest.safeParse(request.body);
        if (!body.success) return reply.code(400).send({ error: "invalid-request" });

        const result = await deps.sessions.signIn(body.data);
        if (!result.ok) return reply.code(401).send({ error: result.error });
        return SignInResponse.parse(result.value);
      },
    );
  });

  server.register(async (signedIn) => {
    const sessions = new WeakMap<FastifyRequest, { readonly identity: Identity; readonly token: string }>();
    const phoneIds = new WeakMap<FastifyRequest, PhoneId>();

    signedIn.addHook("onRequest", async (_request, reply) => {
      reply.header("cache-control", "no-store");
    });

    signedIn.addHook(
      "onRequest",
      signedIn.rateLimit({ max: REQUESTS_PER_MINUTE, timeWindow: "1 minute", keyGenerator: addressKey("signed-in-routes") }),
    );

    signedIn.addHook("onRequest", async (request, reply) => {
      const token = bearerToken(request.headers.authorization);
      if (!token) return reply.code(401).send({ error: "not-signed-in" });
      const identity = await deps.sessions.identityFor(token);
      if (!identity.ok) return reply.code(401).send({ error: "not-signed-in" });
      sessions.set(request, { identity: identity.value, token });
    });

    const sessionOf = (request: FastifyRequest) => {
      const session = sessions.get(request);
      if (!session) throw new Error("Signed-in route reached without a session");
      return session;
    };
    const identityOf = (request: FastifyRequest) => sessionOf(request).identity;
    const sessionTokenOf = (request: FastifyRequest) => sessionOf(request).token;

    signedIn.addHook("onRequest", async (request, reply) => {
      const phoneId = PhoneId.optional().safeParse(request.headers[PHONE_ID_HEADER]);
      if (!phoneId.success) return reply.code(400).send({ error: "invalid-request" });
      if (phoneId.data) phoneIds.set(request, phoneId.data);
    });

    const phoneIdOf = (request: FastifyRequest) => phoneIds.get(request);

    const limitPerIdentity = (
      scope: FastifyInstance,
      name: string,
      { max, timeWindow }: { readonly max: number; readonly timeWindow: "1 minute" | "1 hour" },
    ) => {
      const limit = scope.createRateLimit({
        max,
        timeWindow,
        keyGenerator: (request) => {
          const { provider, subject } = identityOf(request);
          return `${name}:${provider}:${subject}`;
        },
      });
      scope.addHook("onRequest", async (request, reply) => {
        const answer = await limit(request);
        if (!answer.isAllowed && answer.isExceeded) {
          return reply.code(429).header("retry-after", answer.ttlInSeconds).send({ error: "rate-limited" });
        }
      });
    };

    signedIn.get("/household", async (request, reply) => {
      const result = await deps.households.getHouseholdFor(identityOf(request));
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return HouseholdView.parse(result.value);
    });

    signedIn.post("/household", async (request, reply) => {
      const body = HouseholdSetup.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.households.setUpHousehold(identityOf(request), body.data);
      if (!result.ok) return reply.code(409).send({ error: result.error });
      return reply.code(201).send(HouseholdView.parse(result.value));
    });

    signedIn.register(async (editing) => {
      limitPerIdentity(editing, "household-edit", { max: HOUSEHOLD_EDITS_PER_MINUTE, timeWindow: "1 minute" });

      editing.patch("/household", async (request, reply) => {
        const body = HouseholdChanges.safeParse(request.body);
        if (!body.success) return reply.code(400).send({ error: "invalid-request" });

        const result = await deps.households.updateHouseholdFor(identityOf(request), body.data);
        if (!result.ok) {
          return reply.code(HOUSEHOLD_REFUSAL_STATUSES.update[result.error]).send({ error: result.error });
        }
        return HouseholdView.parse(result.value);
      });

      editing.put("/household/members/:id/love-languages", async (request, reply) => {
        const params = MemberParams.safeParse(request.params);
        const body = LoveLanguagesChoice.safeParse(request.body);
        if (!params.success || !body.success) return reply.code(400).send({ error: "invalid-request" });

        const result = await deps.households.setLoveLanguagesFor(identityOf(request), params.data.id, body.data.loveLanguages);
        if (!result.ok) {
          return reply.code(HOUSEHOLD_REFUSAL_STATUSES.setLoveLanguages[result.error]).send({ error: result.error });
        }
        return HouseholdView.parse(result.value);
      });
    });

    signedIn.post("/household/leave", async (request, reply) => {
      const result = await deps.households.leaveHouseholdFor(identityOf(request));
      if (!result.ok) return reply.code(HOUSEHOLD_REFUSAL_STATUSES.leave[result.error]).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.delete("/household", async (request, reply) => {
      const result = await deps.households.deleteHouseholdFor(identityOf(request));
      if (!result.ok) return reply.code(HOUSEHOLD_REFUSAL_STATUSES.delete[result.error]).send({ error: result.error });
      return reply.code(204).send();
    });

    const { householdInvites } = deps;
    if (householdInvites) {
      signedIn.register(async (inviting) => {
        limitPerIdentity(inviting, "household-invite", { max: HOUSEHOLD_INVITES_PER_HOUR, timeWindow: "1 hour" });

        inviting.post("/household/invite", async (request, reply) => {
          const result = await householdInvites.createHouseholdInviteFor(identityOf(request));
          if (!result.ok) return reply.code(HOUSEHOLD_INVITE_REFUSAL_STATUSES.create[result.error]).send({ error: result.error });
          return reply.code(201).send(NewHouseholdInvite.parse(result.value));
        });
      });

      signedIn.get("/household/invite", async (request, reply) => {
        const result = await householdInvites.householdInviteFor(identityOf(request));
        if (!result.ok) return reply.code(HOUSEHOLD_INVITE_REFUSAL_STATUSES.view[result.error]).send({ error: result.error });
        return HouseholdInviteView.parse(result.value);
      });

      signedIn.delete("/household/invite", async (request, reply) => {
        const result = await householdInvites.cancelHouseholdInviteFor(identityOf(request));
        if (!result.ok) return reply.code(HOUSEHOLD_INVITE_REFUSAL_STATUSES.cancel[result.error]).send({ error: result.error });
        return reply.code(204).send();
      });

      signedIn.post("/household/invite/waiting-join/:id/confirm", async (request, reply) => {
        const params = WaitingJoinParams.safeParse(request.params);
        if (!params.success) return reply.code(400).send({ error: "invalid-request" });

        const result = await householdInvites.confirmWaitingJoinFor(identityOf(request), params.data.id);
        if (!result.ok) return reply.code(HOUSEHOLD_INVITE_REFUSAL_STATUSES.confirm[result.error]).send({ error: result.error });
        return reply.code(204).send();
      });

      signedIn.post("/household/invite/waiting-join/:id/decline", async (request, reply) => {
        const params = WaitingJoinParams.safeParse(request.params);
        if (!params.success) return reply.code(400).send({ error: "invalid-request" });

        const result = await householdInvites.declineWaitingJoinFor(identityOf(request), params.data.id);
        if (!result.ok) return reply.code(HOUSEHOLD_INVITE_REFUSAL_STATUSES.decline[result.error]).send({ error: result.error });
        return reply.code(204).send();
      });

      signedIn.register(async (redeeming) => {
        limitPerIdentity(redeeming, "redeem", { max: REDEEMS_PER_HOUR, timeWindow: "1 hour" });

        redeeming.post("/waiting-join", async (request, reply) => {
          const body = JoinCodeToRedeem.safeParse(request.body);
          if (!body.success) return reply.code(400).send({ error: "invalid-request" });

          const result = await householdInvites.redeemJoinCodeFor(
            identityOf(request),
            body.data.joinCode,
            sessionTokenOf(request),
          );
          if (!result.ok) {
            if (result.error === "join-code-not-valid") console.error("Join code refused: join-code-not-valid");
            return reply.code(redeemJoinCodeStatus[result.error]).send({ error: result.error });
          }
          return reply.code(201).send(WaitingToJoin.parse({ status: "waiting" }));
        });
      });

      signedIn.get("/waiting-join", async (request) =>
        JoinProgress.parse(await householdInvites.joinProgressFor(identityOf(request))),
      );

      signedIn.register(async (withdrawing) => {
        limitPerIdentity(withdrawing, "waiting-join-withdraw", {
          max: WAITING_JOIN_WITHDRAWALS_PER_HOUR,
          timeWindow: "1 hour",
        });

        withdrawing.delete("/waiting-join", async (request, reply) => {
          const result = await householdInvites.withdrawWaitingJoinFor(identityOf(request));
          if (!result.ok) return reply.code(HOUSEHOLD_INVITE_REFUSAL_STATUSES.withdraw[result.error]).send({ error: result.error });
          return reply.code(204).send();
        });
      });
    }

    signedIn.get("/topics", async (request, reply) => {
      const result = await deps.topics.listTopicsFor(identityOf(request));
      if (!result.ok) return reply.code(topicStatus[result.error]).send({ error: result.error });
      return TopicInbox.parse(result.value);
    });

    signedIn.post("/topics", async (request, reply) => {
      const body = NewTopic.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.topics.addTopicFor(identityOf(request), body.data);
      if (!result.ok) return reply.code(topicStatus[result.error]).send({ error: result.error });
      return reply.code(201).send(TopicView.parse(result.value));
    });

    signedIn.put("/topics/order", async (request, reply) => {
      const body = TopicOrder.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.topics.reorderTopicsFor(identityOf(request), body.data.order);
      if (!result.ok) return reply.code(topicStatus[result.error]).send({ error: result.error });
      return TopicInbox.parse(result.value);
    });

    signedIn.patch("/topics/:id", async (request, reply) => {
      const params = TopicParams.safeParse(request.params);
      const body = TopicChanges.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "invalid-request" });
      }

      const result = await deps.topics.editTopicFor(identityOf(request), params.data.id, body.data);
      if (!result.ok) return reply.code(topicStatus[result.error]).send({ error: result.error });
      return TopicView.parse(result.value);
    });

    signedIn.delete("/topics/:id", async (request, reply) => {
      const params = TopicParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.topics.removeTopicFor(identityOf(request), params.data.id);
      if (!result.ok) return reply.code(topicStatus[result.error]).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.get("/agenda", async (request, reply) => {
      const result = await deps.agenda.previewAgendaFor(identityOf(request), phoneIdOf(request));
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return AgendaView.parse(result.value);
    });

    signedIn.get("/meeting-schedule", async (request, reply) => {
      const result = await deps.scheduling.getScheduleFor(identityOf(request));
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return MeetingScheduleView.parse(result.value);
    });

    signedIn.put("/meeting-schedule", async (request, reply) => {
      const body = MeetingScheduleSetting.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.scheduling.setScheduleFor(identityOf(request), body.data);
      if (!result.ok) return reply.code(setScheduleStatus[result.error]).send({ error: result.error });
      return MeetingScheduleSaved.parse(result.value);
    });

    signedIn.put("/meeting-schedule/occurrences/:occurrence", async (request, reply) => {
      const params = OccurrenceParams.safeParse(request.params);
      const body = OccurrenceChange.safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.scheduling.changeOccurrenceFor(
        identityOf(request),
        params.data.occurrence,
        body.data,
      );
      if (!result.ok) {
        return reply.code(changeOccurrenceStatus[result.error]).send({ error: result.error });
      }
      return MeetingScheduleSaved.parse(result.value);
    });

    signedIn.post("/meetings", async (request, reply) => {
      const result = await deps.meetings.startUnscheduledMeetingFor(identityOf(request), phoneIdOf(request));
      if (!result.ok) return reply.code(startMeetingStatus[result.error]).send({ error: result.error });
      return reply.code(result.value.joined ? 200 : 201).send(MeetingView.parse(result.value.meeting));
    });

    signedIn.get("/meetings", async (request, reply) => {
      const query = PastMeetingsQuery.safeParse(request.query);
      if (!query.success) return reply.code(400).send({ error: "invalid-request" });

      const { before } = query.data;
      const result = await deps.meetings.pastMeetingsFor(identityOf(request), before ? new Date(before) : undefined);
      if (!result.ok) return reply.code(listPastMeetingsStatus[result.error]).send({ error: result.error });
      return PastMeetings.parse(result.value);
    });

    signedIn.get("/meetings/:id", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.meetings.meetingFor(identityOf(request), params.data.id, phoneIdOf(request));
      if (!result.ok) return reply.code(getMeetingStatus[result.error]).send({ error: result.error });
      return MeetingView.parse(result.value);
    });

    signedIn.get("/meetings/:id/summary", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.summaries.summaryFor(identityOf(request), params.data.id);
      if (!result.ok) return reply.code(summaryLookupStatus[result.error]).send({ error: result.error });
      return SummaryView.parse(result.value);
    });

    signedIn.get("/meetings/:id/transcript", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.summaries.transcriptFor(identityOf(request), params.data.id);
      if (!result.ok) return reply.code(summaryLookupStatus[result.error]).send({ error: result.error });
      return Transcript.parse(result.value);
    });

    signedIn.put("/meetings/:id/consent", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.meetings.recordConsentFor(identityOf(request), params.data.id, phoneIdOf(request));
      if (!result.ok) return reply.code(recordConsentStatus[result.error]).send({ error: result.error });
      return MeetingView.parse(result.value);
    });

    signedIn.put("/meetings/:id/reveal", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.meetings.revealPrivateTopicsFor(identityOf(request), params.data.id);
      if (!result.ok) return reply.code(revealPrivateTopicsStatus[result.error]).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.post("/meetings/:id/upload-slot", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      const body = UploadSlotRequest.nullish().safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.meetings.requestUploadSlotFor(identityOf(request), params.data.id, phoneIdOf(request), body.data ?? undefined);
      if (!result.ok) return reply.code(requestUploadSlotStatus[result.error]).send({ error: result.error });
      return reply.code(201).send(UploadSlotView.parse(result.value));
    });

    signedIn.put("/meetings/:id/upload", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.meetings.confirmUploadFor(identityOf(request), params.data.id, phoneIdOf(request));
      if (!result.ok) return reply.code(confirmUploadStatus[result.error]).send({ error: result.error });
      return MeetingView.parse(result.value);
    });

    signedIn.post("/meetings/:id/end", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      const body = MeetingEnd.nullish().safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.meetings.endMeetingFor(identityOf(request), params.data.id, phoneIdOf(request), body.data ?? undefined);
      if (!result.ok) return reply.code(endMeetingStatus[result.error]).send({ error: result.error });
      return MeetingView.parse(result.value);
    });

    signedIn.post("/meetings/:id/discard-recording", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      const body = RecordingDiscard.safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.meetings.discardRecordingFor(identityOf(request), params.data.id, body.data.slotNumber, phoneIdOf(request));
      if (!result.ok) return reply.code(discardRecordingStatus[result.error]).send({ error: result.error });
      return MeetingView.parse(result.value);
    });

    signedIn.post("/meetings/:id/retry", async (request, reply) => {
      const params = MeetingParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.meetings.retryProcessingFor(identityOf(request), params.data.id);
      if (!result.ok) return reply.code(retryProcessingStatus[result.error]).send({ error: result.error });
      return MeetingView.parse(result.value);
    });

    signedIn.get("/action-items", async (request, reply) => {
      const result = await deps.actionItems.listActionItemsFor(identityOf(request));
      if (!result.ok) return reply.code(actionItemStatus[result.error]).send({ error: result.error });
      return ActionItemList.parse(result.value);
    });

    signedIn.post("/action-items", async (request, reply) => {
      const body = NewActionItem.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.actionItems.addActionItemFor(identityOf(request), body.data);
      if (!result.ok) return reply.code(actionItemStatus[result.error]).send({ error: result.error });
      return reply.code(201).send(ListedActionItemView.parse(result.value));
    });

    signedIn.put("/action-items/:id", async (request, reply) => {
      const params = ActionItemParams.safeParse(request.params);
      const body = NewActionItem.safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.actionItems.editActionItemFor(identityOf(request), params.data.id, body.data);
      if (!result.ok) return reply.code(actionItemStatus[result.error]).send({ error: result.error });
      return ListedActionItemView.parse(result.value);
    });

    signedIn.delete("/action-items/:id", async (request, reply) => {
      const params = ActionItemParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.actionItems.removeActionItemFor(identityOf(request), params.data.id);
      if (!result.ok) return reply.code(actionItemStatus[result.error]).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.put("/action-items/:id/owner", async (request, reply) => {
      const params = ActionItemParams.safeParse(request.params);
      const body = ActionItemOwnerChoice.safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.actionItems.chooseActionItemOwnerFor(identityOf(request), params.data.id, body.data.owner);
      if (!result.ok) return reply.code(actionItemStatus[result.error]).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.put("/action-items/:id/done", async (request, reply) => {
      const params = ActionItemParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.actionItems.markActionItemDoneFor(identityOf(request), params.data.id);
      if (!result.ok) return reply.code(actionItemStatus[result.error]).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.delete("/action-items/:id/done", async (request, reply) => {
      const params = ActionItemParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.actionItems.reopenActionItemFor(identityOf(request), params.data.id);
      if (!result.ok) return reply.code(actionItemStatus[result.error]).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.get("/important-dates", async (request, reply) => {
      const result = await deps.importantDates.listImportantDatesFor(identityOf(request));
      if (!result.ok) return reply.code(importantDateStatus[result.error]).send({ error: result.error });
      return ImportantDateList.parse(result.value);
    });

    signedIn.post("/important-dates", async (request, reply) => {
      const body = ImportantDateToAdd.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.importantDates.addImportantDateFor(identityOf(request), body.data);
      if (!result.ok) return reply.code(importantDateStatus[result.error]).send({ error: result.error });
      return reply.code(201).send(ImportantDateView.parse(result.value));
    });

    signedIn.put("/important-dates/:id", async (request, reply) => {
      const params = ImportantDateParams.safeParse(request.params);
      const body = NewImportantDate.safeParse(request.body);
      if (!params.success || !body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.importantDates.editImportantDateFor(
        identityOf(request),
        params.data.id,
        body.data,
      );
      if (!result.ok) return reply.code(importantDateStatus[result.error]).send({ error: result.error });
      return ImportantDateView.parse(result.value);
    });

    signedIn.delete("/important-dates/:id", async (request, reply) => {
      const params = ImportantDateParams.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.importantDates.removeImportantDateFor(
        identityOf(request),
        params.data.id,
      );
      if (!result.ok) return reply.code(importantDateStatus[result.error]).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.post("/device-tokens", async (request, reply) => {
      const body = DeviceRegistration.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.devices.registerDeviceFor(identityOf(request), body.data.token);
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.post("/device-tokens/unregister", async (request, reply) => {
      const body = DeviceRegistration.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.devices.unregisterDeviceFor(identityOf(request), body.data.token);
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return reply.code(204).send();
    });

    signedIn.register(async (exporting) => {
      limitPerIdentity(exporting, "export", { max: EXPORTS_PER_MINUTE, timeWindow: "1 minute" });

      exporting.get("/household/export", async (request, reply) => {
        const result = await deps.households.exportHouseholdFor(identityOf(request));
        if (!result.ok) return reply.code(404).send({ error: result.error });
        return HouseholdExport.parse(result.value);
      });
    });
  });

  return server;
};
