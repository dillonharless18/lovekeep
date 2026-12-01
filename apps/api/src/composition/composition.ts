import type { FastifyPluginAsync } from "fastify";
import type { ServerDeps } from "../http/server";
import type { Reminders } from "../reminders/shell";
import type { PreMeetingReminders } from "../scheduling/pre-meeting-reminders";

export type Composition = ServerDeps & {
  readonly reminders: Reminders;
  readonly preMeetingReminders: PreMeetingReminders;
  readonly dispatchesRemindersInProcess: boolean;
  readonly extraRoutes?: FastifyPluginAsync;
  readonly requestTimeoutMs?: number;
};
