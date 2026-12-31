import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../postgres/database";
import { makeFreshDatabases } from "./fresh-databases";
import { untilWaitingForALock, waitsForLocks } from "./postgres-locks";

const databases = makeFreshDatabases();
let db: Kysely<Database>;

beforeAll(async () => {
  ({ db } = await databases.create());
});

afterAll(databases.closeAll);

describe("waiting until statements queue behind a lock", () => {
  it("is allowed as many times as the test's limit was made for, and then fails saying so", waitsForLocks(2), async () => {
    await untilWaitingForALock(db, 0);
    await untilWaitingForALock(db, 0);

    await expect(untilWaitingForALock(db, 0)).rejects.toThrow(
      "This is lock wait 3 of a test whose limit has time for 2: give it waitsForLocks(3)",
    );
  });

  it("fails in a test on the ordinary limit", async () => {
    await expect(untilWaitingForALock(db, 0)).rejects.toThrow(
      "This is lock wait 1 of a test whose limit has time for 0: give it waitsForLocks(1)",
    );
  });
});
