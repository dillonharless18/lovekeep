import type { FastifyPluginAsync } from "fastify";
import type { ServerDeps } from "../http/server";
import type { Reminders } from "../reminders/shell";

export type Composition = ServerDeps & {
  readonly reminders: Reminders;
  readonly dispatchesRemindersInProcess: boolean;
  readonly extraRoutes?: FastifyPluginAsync;
  readonly requestTimeoutMs?: number;
};
