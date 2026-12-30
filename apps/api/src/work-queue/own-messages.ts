import { MeetingId } from "@lovekeep/shared";
import { randomUUID } from "node:crypto";
import type { Clock, Pause } from "../clock/ports";
import type { HeldMessage } from "./core";
import { Job } from "./job";
import type { WorkQueue, WorkQueueReader } from "./ports";

type Sent = { readonly job: Job; readonly held?: HeldMessage; readonly hiddenUntil: number; readonly isGone: boolean };

export type SharedQueues = {
  readonly queue: WorkQueue;
  readonly reader: WorkQueueReader;
  readonly deadLetterReader: Pick<WorkQueueReader, "takeNext" | "finish">;
  readonly clock: Clock;
  readonly pause: Pause;
  readonly report: (line: string) => void;
};

const TO_EMPTY = { leaseSeconds: 30, waitSeconds: 2 };
const EMPTY_ANSWERS_TO_TRUST = 2;

const meetingIdIn = (message: unknown) => Job.safeParse(message).data?.meetingId;

export const makeOwnMessages = ({ queue, reader, deadLetterReader, clock, pause, report }: SharedQueues) => {
  let sent: ReadonlyMap<MeetingId | undefined, Sent> = new Map();
  let deadLetters: readonly Job[] = [];
  let maybeHiddenUntil = 0;

  const note = (id: MeetingId | undefined, change: Partial<Sent>) => {
    const known = sent.get(id);
    if (known) sent = new Map(sent).set(id, { ...known, ...change });
  };
  const idOf = ({ receipt }: HeldMessage) => [...sent].find(([, { held }]) => held?.receipt === receipt)?.[0];
  const leaseEnd = (leaseSeconds: number) => clock.now().getTime() + leaseSeconds * 1_000;

  const askingToHide = async <Answer>(leaseSeconds: number, ask: () => Promise<Answer>) => {
    try {
      return await ask();
    } catch (error) {
      maybeHiddenUntil = Math.max(maybeHiddenUntil, leaseEnd(leaseSeconds));
      throw error;
    }
  };

  const ownReader: WorkQueueReader = {
    takeNext: async (terms) => {
      for (;;) {
        const held = await askingToHide(terms.leaseSeconds, () => reader.takeNext(terms));
        if (!held) return undefined;
        const id = meetingIdIn(held.message);
        const known = sent.get(id);
        if (known && !known.isGone) {
          note(id, { held, hiddenUntil: leaseEnd(terms.leaseSeconds) });
          return { ...held, message: known.job };
        }
        report(known ? "Deleted a finished message SQS handed out again" : "Deleted a message this test didn't send");
        await reader.finish(held);
      }
    },
    finish: async (held) => {
      await reader.finish(held);
      note(idOf(held), { isGone: true });
    },
    keepHolding: async (held, leaseSeconds) => {
      await askingToHide(leaseSeconds, () => reader.keepHolding(held, leaseSeconds));
      note(idOf(held), { hiddenUntil: leaseEnd(leaseSeconds) });
    },
    letGo: async (held) => {
      await reader.letGo(held);
      note(idOf(held), { hiddenUntil: 0 });
    },
  };

  const empty = async (from: SharedQueues["deadLetterReader"]) => {
    const found: (MeetingId | undefined)[] = [];
    for (let emptyInARow = 0; emptyInARow < EMPTY_ANSWERS_TO_TRUST; ) {
      const held = await from.takeNext(TO_EMPTY);
      emptyInARow = held ? 0 : emptyInARow + 1;
      if (!held) continue;
      await from.finish(held);
      found.push(meetingIdIn(held.message));
    }
    return found;
  };

  const collectDeadLetters = async () => {
    for (const id of await empty(deadLetterReader)) {
      const known = sent.get(id);
      if (known && !known.isGone) deadLetters = [...deadLetters, known.job];
      note(id, { isGone: true });
    }
    return deadLetters;
  };

  return {
    reader: ownReader,
    enqueue: async (job: Job) => {
      const meetingId = MeetingId.parse(randomUUID());
      sent = new Map(sent).set(meetingId, { job, hiddenUntil: 0, isGone: false });
      await queue.enqueue({ ...job, meetingId });
    },
    deadLetters: collectDeadLetters,
    clearUp: async () => {
      const startedAt = clock.now().getTime();
      for (const { held, hiddenUntil, isGone } of sent.values()) {
        if (!held || isGone || hiddenUntil <= startedAt) continue;
        await ownReader.finish(held).catch(() => {
          maybeHiddenUntil = Math.max(maybeHiddenUntil, hiddenUntil);
        });
      }
      await pause(Math.max(0, maybeHiddenUntil - clock.now().getTime()));
      try {
        await empty(reader);
      } finally {
        await collectDeadLetters();
      }
    },
  };
};
