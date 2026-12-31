import type { Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Database } from "../postgres/database";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { hold } from "../testing/hold";
import { makePostgresRequestCounter } from "./postgres-request-counter";
import { describeRequestCounter } from "./request-counter.shared-suite";

const databases = makeFreshDatabases();
let db: Kysely<Database>;

beforeAll(async () => {
  ({ db } = await databases.createMigrated());
});

afterAll(databases.closeAll);

const secret = "a-request-counter-secret-for-tests-only";
const MINUTE_MS = 60_000;
const noon = new Date("2026-11-20T12:00:00.000Z");
const oneMinuteOn = new Date(noon.getTime() + MINUTE_MS);

const emptyCounter = async () => {
  await db.deleteFrom("request_windows").execute();
  return makePostgresRequestCounter(db, secret);
};

describeRequestCounter("Postgres", async () => ({ counter: await emptyCounter(), otherKeys: 200 }));

it("removes what it can without waiting for a window being counted, which loses nothing", async () => {
  const counter = await emptyCounter();
  for (const key of ["alex", "sam"]) await counter.count({ key, windowMs: MINUTE_MS, now: noon });
  const counted = hold();
  const removed = hold();
  const counting = db.transaction().execute(async (trx) => {
    await makePostgresRequestCounter(trx, secret).count({ key: "alex", windowMs: MINUTE_MS, now: oneMinuteOn });
    counted.release();
    await removed.released;
  });
  await counted.released;

  const removing = counter.removeExpired({ now: oneMinuteOn, atMost: 10 }).finally(removed.release);

  expect(await removing).toBe(1);
  await counting;
  expect((await counter.count({ key: "alex", windowMs: MINUTE_MS, now: oneMinuteOn })).requests).toBe(2);
});

// Reads the table directly: what it stores can't be seen through the counter.
it("stores no address, provider or subject, nor a hash anyone without the secret could match to one", async () => {
  await emptyCounter();
  const key = "redeem:apple:apple-alex";
  const storedWith = async (countersSecret: string) => {
    await db.deleteFrom("request_windows").execute();
    await makePostgresRequestCounter(db, countersSecret).count({ key, windowMs: MINUTE_MS, now: noon });
    return db.selectFrom("request_windows").selectAll().execute();
  };

  const [stored] = await storedWith(secret);
  const [storedWithAnotherSecret] = await storedWith("another-secret-for-tests-only");

  expect(stored).toEqual({ key_hash: expect.stringMatching(/^[\w-]{43}$/), requests: 1, resets_at: oneMinuteOn });
  expect(storedWithAnotherSecret?.key_hash).not.toBe(stored?.key_hash);
});

// Reads the table directly: the counter never gives back the hash it stores.
it("stores the same hash for a key from one release to the next", async () => {
  const counter = await emptyCounter();

  await counter.count({ key: "redeem:apple:apple-alex", windowMs: MINUTE_MS, now: noon });

  expect(await db.selectFrom("request_windows").select("key_hash").execute()).toEqual([
    { key_hash: "Rq5mKMwj16ho3cTtJELkq6yPNrBz-tjEBYOrZ6XSRZ4" },
  ]);
});
