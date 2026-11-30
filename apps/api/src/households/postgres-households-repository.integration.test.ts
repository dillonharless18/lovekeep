import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { describeHouseholdsRepository } from "./households-repository.shared-suite";
import { makePostgresHouseholdsRepository } from "./postgres-households-repository";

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

describeHouseholdsRepository(
  "Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return makePostgresHouseholdsRepository(db);
  },
  {
    leaveOnlyTheFirstMember: async (householdId) => {
      await db.deleteFrom("members").where("household_id", "=", householdId).where("position", ">", 0).execute();
    },
  },
);
