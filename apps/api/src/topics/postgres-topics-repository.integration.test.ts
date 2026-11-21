import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { MAX_OPEN_TOPICS, TopicId } from "@kin/shared";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Household } from "../households/core";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { topicsExportSection, topicsOwnerSubject } from "./household-data-subject";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { makePostgresTopicsRepository } from "./postgres-topics-repository";
import { describeTopicsRepository } from "./topics-repository.shared-suite";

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

const storeHouseholds = async (households: readonly Household[]) => {
  await db.deleteFrom("households").execute();
  const householdsRepository = makePostgresHouseholdsRepository(db);
  for (const household of households) {
    const created = await householdsRepository.create(household);
    if (!created.ok) throw new Error(created.error);
  }
};

describeTopicsRepository("Postgres", async (households) => {
  await storeHouseholds(households);
  return makePostgresTopicsRepository(db);
});

it("refuses a Topic whose author is a Member of another Household", async () => {
  await storeHouseholds([alexAndSam, jordanAndRiley]);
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
      inboxHoldsAtMost: MAX_OPEN_TOPICS,
    }),
  ).rejects.toThrow(/topics_author_fkey/);
});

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
