import {
  HouseholdChanges,
  HouseholdExport,
  HouseholdSetup,
  HouseholdView,
  SignInRequest,
  SignInResponse,
  type HouseholdErrors,
} from "@kin/shared";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyRequest } from "fastify";
import type { Households } from "../households/shell";
import type { Identity } from "../sessions/core";
import type { Sessions } from "../sessions/shell";

export type ServerDeps = {
  readonly sessions: Sessions;
  readonly households: Households;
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
    // set a tighter `config.rateLimit`: give such a route a child scope with
    // its own rateLimit() hook instead.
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

    signedIn.get("/household/export", async (request, reply) => {
      const result = await deps.households.exportHouseholdFor(identityOf(request));
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return HouseholdExport.parse(result.value);
    });
  });

  return server;
};
