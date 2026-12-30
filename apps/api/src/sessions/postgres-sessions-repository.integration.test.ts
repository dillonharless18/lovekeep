import type { Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Database } from "../postgres/database";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { makePostgresSessionsRepository } from "./postgres-sessions-repository";
import { describeSessionsRepository } from "./sessions-repository.shared-suite";

const databases = makeFreshDatabases();
let db: Kysely<Database>;

beforeAll(async () => {
  ({ db } = await databases.createMigrated());
});

afterAll(databases.closeAll);

describeSessionsRepository("Postgres", async () => {
  await db.deleteFrom("sessions").execute();
  return makePostgresSessionsRepository(db);
});

// Reads the table directly: "never store the raw token" is a property of the
// stored data, which the repository's own interface can't show.
it("stores no raw session token", async () => {
  await db.deleteFrom("sessions").execute();
  await makePostgresSessionsRepository(db).save("token-for-alex", {
    provider: "apple",
    subject: "apple-alex",
  });

  const rows = await db.selectFrom("sessions").selectAll().execute();
  expect(JSON.stringify(rows)).not.toContain("token-for-alex");
});
