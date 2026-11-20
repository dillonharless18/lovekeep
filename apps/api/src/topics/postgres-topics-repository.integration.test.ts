import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { topicsExportSection, topicsOwnerSubject } from "./household-data-subject";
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
