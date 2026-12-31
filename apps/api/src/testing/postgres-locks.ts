import type { Result } from "@lovekeep/shared";
import { sql, type Kysely, type Transaction } from "kysely";
import { expect, TestRunner } from "vitest";
import type { Database } from "../postgres/database";
import { INTEGRATION_TEST_LIMIT_MS, LOCK_WAIT_LIMIT_MS } from "./time-limits";

const statementsWaitingForALock = async (db: Kysely<Database>) => {
  const { rows } = await sql<{ waiting: number }>`
    select count(*)::int as waiting from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'`.execute(db);
  return rows[0]?.waiting;
};

export const waitsForLocks = (times: number) => ({ timeout: INTEGRATION_TEST_LIMIT_MS + times * LOCK_WAIT_LIMIT_MS });

const waitsSoFar = new WeakMap<object, number>();

const countWaitWithinLimit = () => {
  const test = TestRunner.getCurrentTest();
  if (!test) throw new Error("Only a test can wait for a lock");
  const waits = (waitsSoFar.get(test) ?? 0) + 1;
  waitsSoFar.set(test, waits);
  const allowed = Math.floor((test.timeout - INTEGRATION_TEST_LIMIT_MS) / LOCK_WAIT_LIMIT_MS);
  if (waits > allowed) {
    throw new Error(`This is lock wait ${waits} of a test whose limit has time for ${allowed}: give it waitsForLocks(${waits})`);
  }
};

export const untilWaitingForALock = async (db: Kysely<Database>, statements: number) => {
  countWaitWithinLimit();
  await expect.poll(() => statementsWaitingForALock(db), { timeout: LOCK_WAIT_LIMIT_MS }).toBe(statements);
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
      await untilWaitingForALock(db, started.length);
    }
    await whileQueued();
    return { underWay: started };
  });
  return Promise.all(underWay);
};
