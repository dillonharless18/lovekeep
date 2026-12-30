import { MeetingId } from "@lovekeep/shared";
import { randomUUID } from "node:crypto";
import type { Clock, Pause } from "../clock/ports";
import type { HeldMessage } from "./core";
import { Job } from "./job";
import type { WorkQueue, WorkQueueReader } from "./ports";
import { EMPTY_ANSWERS_TO_TRUST } from "./run-test-queue-until-empty";

type Sent = {
  readonly meetingId: MeetingId;
  readonly held?: HeldMessage;
  readonly hiddenUntil: number;
  readonly isGone: boolean;
};

export type SharedQueues = {
  readonly queue: WorkQueue;
  readonly reader: WorkQueueReader;
  readonly deadLetterReader: Pick<WorkQueueReader, "takeNext" | "finish">;
  readonly clock: Clock;
  readonly pause: Pause;
  readonly report: (line: string) => void;
};

const TO_EMPTY = { leaseSeconds: 10, waitSeconds: 2 };
const LONGEST_WITH_OTHER_MESSAGES_MS = 6_000;

const travellingIdOf = (message: unknown) => Job.safeParse(message).data?.meetingId;

export const makeLiveTestMessages = ({ queue, reader, deadLetterReader, clock, pause, report }: SharedQueues) => {
  let sent: ReadonlyMap<MeetingId | undefined, Sent> = new Map();
  let deadLetters: readonly unknown[] = [];
  let maybeHiddenUntil = 0;

  const nowMs = () => clock.now().getTime();
  const leaseEnd = (leaseSeconds: number) => nowMs() + leaseSeconds * 1_000;
  const note = (id: MeetingId | undefined, change: Partial<Sent>) => {
    const known = sent.get(id);
    if (known) sent = new Map(sent).set(id, { ...known, ...change });
  };
  const idOf = ({ receipt }: HeldMessage) => [...sent].find(([, { held }]) => held?.receipt === receipt)?.[0];

  const ownAmong = ({ message }: HeldMessage) => {
    const id = travellingIdOf(message);
    const known = sent.get(id);
    if (known && !known.isGone) return { id, message: Object.assign({}, message, { meetingId: known.meetingId }) };
    report(known ? "Deleted a finished message SQS handed out again" : "Deleted a message this test didn't send");
    return undefined;
  };

  const otherMessagesLimit = (ms: number) => {
    const endsAt = nowMs() + ms;
    return () => {
      if (nowMs() >= endsAt) throw new Error("Other messages keep arriving: is another run using these queues?");
    };
  };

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
      const checkLimit = otherMessagesLimit(terms.waitSeconds * 1_000 + LONGEST_WITH_OTHER_MESSAGES_MS);
      for (;;) {
        const held = await askingToHide(terms.leaseSeconds, () => reader.takeNext(terms));
        if (!held) return undefined;
        const own = ownAmong(held);
        if (own) {
          note(own.id, { held, hiddenUntil: leaseEnd(terms.leaseSeconds) });
          return { ...held, message: own.message };
        }
        await askingToHide(terms.leaseSeconds, () => reader.finish(held));
        checkLimit();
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

  const empty = async (from: SharedQueues["deadLetterReader"], found: (message: unknown) => void = () => {}) => {
    const checkLimit = otherMessagesLimit(LONGEST_WITH_OTHER_MESSAGES_MS);
    for (let emptyInARow = 0; emptyInARow < EMPTY_ANSWERS_TO_TRUST; ) {
      const held = await askingToHide(TO_EMPTY.leaseSeconds, () => from.takeNext(TO_EMPTY));
      emptyInARow = held ? 0 : emptyInARow + 1;
      if (!held) continue;
      await askingToHide(TO_EMPTY.leaseSeconds, () => from.finish(held));
      const own = ownAmong(held);
      if (!own) checkLimit();
      if (own) found(own.message);
      note(own?.id, { isGone: true });
    }
  };

  const collectDeadLetters = async () => {
    await empty(deadLetterReader, (message) => {
      deadLetters = [...deadLetters, message];
    });
    return deadLetters;
  };

  const emptyBothOnceNothingIsHidden = async () => {
    await pause(Math.max(0, maybeHiddenUntil - nowMs()));
    try {
      await empty(reader);
    } finally {
      await collectDeadLetters();
    }
  };

  return {
    reader: ownReader,
    enqueue: async (job: Job) => {
      const travellingId = MeetingId.parse(randomUUID());
      sent = new Map(sent).set(travellingId, { meetingId: job.meetingId, hiddenUntil: 0, isGone: false });
      await queue.enqueue({ ...job, meetingId: travellingId });
    },
    deadLetters: collectDeadLetters,
    clearUp: async () => {
      const startedAt = nowMs();
      for (const { held, hiddenUntil, isGone } of sent.values()) {
        if (!held || isGone || hiddenUntil <= startedAt) continue;
        await ownReader.finish(held).catch(() => {
          maybeHiddenUntil = Math.max(maybeHiddenUntil, hiddenUntil);
        });
      }
      await emptyBothOnceNothingIsHidden().catch(emptyBothOnceNothingIsHidden);
    },
  };
};
