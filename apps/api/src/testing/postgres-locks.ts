import type { Result } from "@lovekeep/shared";
import { sql, type Kysely, type Transaction } from "kysely";
import { expect } from "vitest";
import type { Database } from "../postgres/database";
import { LOCK_WAIT_LIMIT_MS } from "./time-limits";

export const statementsWaitingForALock = async (db: Kysely<Database>) => {
  const { rows } = await sql<{ waiting: number }>`
    select count(*)::int as waiting from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'`.execute(db);
  return rows[0]?.waiting;
};

export type Outcome = Promise<Result<void, string> | string | void>;

export const queuedBehind = async (
  db: Kysely<Database>,
  lock: (trx: Transaction<Database>) => Promise<unknown>,
  operations: readonly (() => Outcome)[],
  whileQueued: () => Promise<unknown> = async () => undefined,
) => {
  const { underWay } = await db.transaction().execute(async (trx) => {
    await lock(trx);
    const started: Outcome[] = [];
    for (const operation of operations) {
      started.push(operation());
      await expect.poll(() => statementsWaitingForALock(db), { timeout: LOCK_WAIT_LIMIT_MS }).toBe(started.length);
    }
    await whileQueued();
    return { underWay: started };
  });
  return Promise.all(underWay);
};
