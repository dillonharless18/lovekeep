import {
  EXPORTS_PER_MINUTE,
  HouseholdChanges,
  HouseholdExport,
  HouseholdSetup,
  HouseholdView,
  LocalDate,
  MeetingScheduleSaved,
  MeetingScheduleSetting,
  MeetingScheduleView,
  MeetingView,
  OccurrenceChange,
  SignInRequest,
  NewTopic,
  SignInResponse,
  TopicChanges,
  TopicId,
  TopicInbox,
  TopicOrder,
  TopicView,
  type HouseholdErrors,
  type TopicErrors,
  type MeetingScheduleErrors,
} from "@kin/shared";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyRequest } from "fastify";
import { z } from "zod";
import type { Households } from "../households/shell";
import type { Meetings } from "../meetings/shell";
import type { Scheduling } from "../scheduling/shell";
import type { Identity } from "../sessions/core";
import type { Sessions } from "../sessions/shell";
import type { Topics } from "../topics/shell";

export type ServerDeps = {
  readonly sessions: Sessions;
  readonly households: Households;
  readonly topics: Topics;
  readonly scheduling: Scheduling;
  readonly meetings: Meetings;
};

const bearerToken = (authorization: string | undefined) =>
  authorization?.match(/^Bearer (\S+)$/)?.[1];

// Per caller: their IP address, as reported by a trusted proxy when the
// request came through one.
export const SIGN_IN_ATTEMPTS_PER_MINUTE = 10;
export const REQUESTS_PER_MINUTE = 120;

const updateHouseholdStatus: Readonly<Record<HouseholdErrors["update"], number>> = {
  "household-not-set-up": 404,
  "member-not-in-household": 422,
  "email-owned-by-member": 403,
};

const topicStatus: Readonly<Record<TopicErrors[keyof TopicErrors], number>> = {
  "household-not-set-up": 404,
  "topic-not-found": 404,
  "not-topic-author": 403,
  "topic-inbox-full": 409,
  "order-out-of-date": 409,
};

const TopicParams = z.object({ id: TopicId });

const changeOccurrenceStatus: Readonly<Record<MeetingScheduleErrors["changeOccurrence"], number>> = {
  "household-not-set-up": 404,
  "no-meeting-schedule": 404,
  "not-an-occurrence": 422,
  "occurrence-over": 422,
  "move-to-past": 422,
  "too-many-changes": 422,
};

const OccurrenceParams = z.object({ occurrence: LocalDate });

export const buildServer = (
  deps: ServerDeps,
  // The proxies whose X-Forwarded-For is believed, by address or CIDR range.
  // None unless deployed behind one; anyone else's header is ignored.
  options: { readonly trustedProxies?: readonly string[] } = {},
) => {
  const server = Fastify(
    options.trustedProxies ? { trustProxy: [...options.trustedProxies] } : {},
  );

  // Callers learn only that something failed. Malformed requests (bad JSON,
  // say) are their fault; anything else is ours, and its detail stays in the
  // server's log.
  server.setErrorHandler((error, _request, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 429) return reply.code(429).send({ error: "rate-limited" });
    if (status !== undefined && status >= 400 && status < 500) {
      return reply.code(status).send({ error: "invalid-request" });
    }
    console.error(error);
    return reply.code(500).send({ error: "internal" });
  });

  // Sign-in is limited tightly, since each attempt checks a token with Apple
  // and stores a session; signed-in routes generously. The routes are
  // registered after the plugin, so its hooks see them.
  server.register(rateLimit, { global: false });

  server.register(async (signIn) => {
    signIn.post(
      "/sessions",
      { config: { rateLimit: { max: SIGN_IN_ATTEMPTS_PER_MINUTE, timeWindow: "1 minute" } } },
      async (request, reply) => {
        const body = SignInRequest.safeParse(request.body);
        if (!body.success) return reply.code(400).send({ error: "invalid-request" });

        const result = await deps.sessions.signIn(body.data);
        if (!result.ok) return reply.code(401).send({ error: result.error });
        return SignInResponse.parse(result.value);
      },
    );
  });

  // Every route in here needs a session. The Household always comes from the
  // signed-in identity, never from the request, so no route can name another
  // Household's data.
  server.register(async (signedIn) => {
    const identities = new WeakMap<FastifyRequest, Identity>();

    // Before the session check, so callers with invalid tokens are limited too.
    // It also marks each request as checked, so a route in this scope can't
    // set a tighter `config.rateLimit`, and a child scope's own rateLimit()
    // hook is skipped too. Give such a route a child scope whose hook checks a
    // `createRateLimit()` limiter instead, as the export route does.
    signedIn.addHook(
      "onRequest",
      signedIn.rateLimit({ max: REQUESTS_PER_MINUTE, timeWindow: "1 minute" }),
    );

    signedIn.addHook("onRequest", async (request, reply) => {
      const token = bearerToken(request.headers.authorization);
      const identity = token ? await deps.sessions.identityFor(token) : undefined;
      if (!identity?.ok) return reply.code(401).send({ error: "not-signed-in" });
      identities.set(request, identity.value);
    });

    const identityOf = (request: FastifyRequest) => {
      const identity = identities.get(request);
      if (!identity) throw new Error("Signed-in route reached without a session");
      return identity;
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

    signedIn.patch("/household", async (request, reply) => {
      const body = HouseholdChanges.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.households.updateHouseholdFor(identityOf(request), body.data);
      if (!result.ok) {
        return reply.code(updateHouseholdStatus[result.error]).send({ error: result.error });
      }
      return HouseholdView.parse(result.value);
    });

    // Deletes the caller's Household and everything every module keeps for it,
    // and signs out all its Members, this session included.
    signedIn.delete("/household", async (request, reply) => {
      const result = await deps.households.deleteHouseholdFor(identityOf(request));
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return reply.code(204).send();
    });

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

    signedIn.get("/meeting-schedule", async (request, reply) => {
      const result = await deps.scheduling.getScheduleFor(identityOf(request));
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return MeetingScheduleView.parse(result.value);
    });

    // Sets the recurring Meeting slot, or changes it, and updates the
    // calendar invite.
    signedIn.put("/meeting-schedule", async (request, reply) => {
      const body = MeetingScheduleSetting.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.scheduling.setScheduleFor(identityOf(request), body.data);
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return MeetingScheduleSaved.parse(result.value);
    });

    // Skips or moves the one Meeting the recurrence puts on that date, or
    // puts it back, and updates the calendar invite.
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

    // Starts a Meeting now, scheduled or not: 201 for a new one, 200 when it
    // joins the one already in progress.
    signedIn.post("/meetings", async (request, reply) => {
      const result = await deps.meetings.startUnscheduledMeetingFor(identityOf(request));
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return reply.code(result.value.joined ? 200 : 201).send(MeetingView.parse(result.value.meeting));
    });

    // Each export reads everything every module keeps, so it gets a tighter
    // limit of its own on top of the scope's, counted per signed-in identity
    // (the session is checked by now), so people sharing an address don't
    // use up each other's exports.
    signedIn.register(async (exporting) => {
      const exportLimit = exporting.createRateLimit({
        max: EXPORTS_PER_MINUTE,
        timeWindow: "1 minute",
        keyGenerator: (request) => {
          const { provider, subject } = identityOf(request);
          return `export:${provider}:${subject}`;
        },
      });
      exporting.addHook("onRequest", async (request, reply) => {
        const limit = await exportLimit(request);
        if (!limit.isAllowed && limit.isExceeded) {
          return reply
            .code(429)
            .header("retry-after", limit.ttlInSeconds)
            .send({ error: "rate-limited" });
        }
      });

      exporting.get("/household/export", async (request, reply) => {
        const result = await deps.households.exportHouseholdFor(identityOf(request));
        if (!result.ok) return reply.code(404).send({ error: result.error });
        return HouseholdExport.parse(result.value);
      });
    });
  });

  return server;
};
