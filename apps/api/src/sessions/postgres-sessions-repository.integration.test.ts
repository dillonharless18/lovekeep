import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { sessionsExportSection, sessionsOwnerSubject } from "./household-data-subject";
import { makePostgresSessionsRepository } from "./postgres-sessions-repository";
import { describeSessionsRepository } from "./sessions-repository.shared-suite";

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  db = connectDatabase(container.getConnectionUri());
  await migrateToLatest(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

describeSessionsRepository("Postgres", async () => {
  await db.deleteFrom("sessions").execute();
  return makePostgresSessionsRepository(db);
});

// Sessions' part in deleting a Household, over Postgres as the composition
// root wires it.
describeHouseholdDataOwner(
  "Sessions over Postgres",
  async () => {
    await db.deleteFrom("sessions").execute();
    return sessionsOwnerSubject(makePostgresSessionsRepository(db));
  },
  sessionsExportSection,
);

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
