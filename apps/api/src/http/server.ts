import {
  CoupleChanges,
  CoupleSetup,
  CoupleView,
  SignInRequest,
  SignInResponse,
} from "@kin/shared";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyRequest } from "fastify";
import type { Couples } from "../couples/shell";
import type { Identity } from "../sessions/core";
import type { Sessions } from "../sessions/shell";

export type ServerDeps = {
  readonly sessions: Sessions;
  readonly couples: Couples;
};

const bearerToken = (authorization: string | undefined) =>
  authorization?.match(/^Bearer (\S+)$/)?.[1];

// Per caller (their IP address, as seen through any trusted proxies).
export const SIGN_IN_ATTEMPTS_PER_MINUTE = 10;
export const REQUESTS_PER_MINUTE = 120;

export const buildServer = (
  deps: ServerDeps,
  // Proxy hops to trust for the caller's address; none unless deployed
  // behind one, since a trusted X-Forwarded-For could be spoofed otherwise.
  options: { readonly trustProxy?: number } = {},
) => {
  const hops = options.trustProxy ?? 0;
  // Trust the first `hops` addresses in the chain: the proxies in front of us.
  const server = Fastify({ trustProxy: (_address: string, hop: number) => hop < hops });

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

  // Every route in here needs a session. The Couple always comes from the
  // signed-in identity, never from the request, so no route can name another
  // Couple's data.
  server.register(async (signedIn) => {
    const identities = new WeakMap<FastifyRequest, Identity>();

    // Before the session check, so callers with invalid tokens are limited too.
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

    signedIn.get("/couple", async (request, reply) => {
      const result = await deps.couples.getCoupleFor(identityOf(request));
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return CoupleView.parse(result.value);
    });

    signedIn.post("/couple", async (request, reply) => {
      const body = CoupleSetup.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.couples.setUpCouple(identityOf(request), body.data);
      if (!result.ok) return reply.code(409).send({ error: result.error });
      return reply.code(201).send(CoupleView.parse(result.value));
    });

    signedIn.patch("/couple", async (request, reply) => {
      const body = CoupleChanges.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: "invalid-request" });

      const result = await deps.couples.updateCoupleFor(identityOf(request), body.data);
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return CoupleView.parse(result.value);
    });
  });

  return server;
};
