import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { HouseholdId, MemberId, TopicId } from "@kin/shared";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Household } from "../households/core";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { topicsExportSection, topicsOwnerSubject } from "./household-data-subject";
import { makePostgresTopicsRepository } from "./postgres-topics-repository";
import { describeTopicsRepository } from "./topics-repository.shared-suite";

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    {
      id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
      name: "Alex",
      identity: { provider: "apple", subject: "apple-alex" },
    },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" },
  ],
};

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    {
      id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"),
      name: "Jordan",
      identity: { provider: "apple", subject: "apple-jordan" },
    },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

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

// Topics belong to stored Households and Members, so each test starts from
// none and stores the ones it uses.
describeTopicsRepository("Postgres", async (households) => {
  await db.deleteFrom("households").execute();
  const householdsRepository = makePostgresHouseholdsRepository(db);
  for (const household of households) {
    const created = await householdsRepository.create(household);
    if (!created.ok) throw new Error(created.error);
  }
  return makePostgresTopicsRepository(db);
});

// The schema's own guard, which the repository's interface can't show: the
// core only ever names the caller's own Member as author, and the table
// refuses anything else.
it("refuses a Topic whose author is a Member of another Household", async () => {
  await db.deleteFrom("households").execute();
  const householdsRepository = makePostgresHouseholdsRepository(db);
  for (const household of [alexAndSam, jordanAndRiley]) {
    const created = await householdsRepository.create(household);
    if (!created.ok) throw new Error(created.error);
  }
  const [jordan] = jordanAndRiley.members;

  await expect(
    makePostgresTopicsRepository(db).add(alexAndSam.id, {
      topic: {
        id: TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
        author: jordan.id,
        text: "Not my Household",
        private: false,
        position: 0,
        addedAt: new Date("2026-11-20T09:30:00.000Z"),
      },
      inboxHoldsAtMost: 100,
    }),
  ).rejects.toThrow(/topics_author_fkey/);
});

// Topics' part in deleting and exporting a Household, over Postgres as the
// composition root wires it.
describeHouseholdDataOwner(
  "Topics over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return topicsOwnerSubject({
      householdsRepository: makePostgresHouseholdsRepository(db),
      topicsRepository: makePostgresTopicsRepository(db),
    });
  },
  topicsExportSection,
);
