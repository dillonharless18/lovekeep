import { CoupleId, CoupleView } from "@huddle/shared";
import Fastify from "fastify";
import type { Couples } from "../couples/shell";

export type ServerDeps = {
  readonly couples: Couples;
};

export const buildServer = (deps: ServerDeps) => {
  const server = Fastify();

  // Open lookup for the walking skeleton only: ticket 02 replaces it with
  // sign-in and scopes every request to the signed-in Member's Couple.
  server.get<{ Params: { coupleId: string } }>(
    "/couples/:coupleId",
    async (request, reply) => {
      const coupleId = CoupleId.safeParse(request.params.coupleId);
      if (!coupleId.success) {
        return reply.code(400).send({ error: "invalid-couple-id" });
      }

      const result = await deps.couples.getCouple(coupleId.data);
      if (!result.ok) return reply.code(404).send({ error: result.error });
      return CoupleView.parse(result.value);
    },
  );

  return server;
};
