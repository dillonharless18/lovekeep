import {
  CoupleChanges,
  CoupleSetup,
  CoupleView,
  SignInRequest,
  SignInResponse,
} from "@kin/shared";
import Fastify, { type FastifyRequest } from "fastify";
import type { Couples } from "../couples/shell";
import type { ExternalIdentity } from "../sessions/core";
import type { Sessions } from "../sessions/shell";

export type ServerDeps = {
  readonly sessions: Sessions;
  readonly couples: Couples;
};

const bearerToken = (authorization: string | undefined) =>
  authorization?.match(/^Bearer (\S+)$/)?.[1];

export const buildServer = (deps: ServerDeps) => {
  const server = Fastify();

  server.post("/sessions", async (request, reply) => {
    const body = SignInRequest.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid-request" });

    const result = await deps.sessions.signIn(body.data);
    if (!result.ok) return reply.code(401).send({ error: result.error });
    return SignInResponse.parse(result.value);
  });

  // Every route in here needs a session. The Couple always comes from the
  // signed-in identity, never from the request, so no route can name another
  // Couple's data.
  server.register(async (signedIn) => {
    const identities = new WeakMap<FastifyRequest, ExternalIdentity>();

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
