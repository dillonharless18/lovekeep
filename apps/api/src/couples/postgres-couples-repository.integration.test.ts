import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { describeCouplesRepository } from "./couples-repository.shared-suite";
import { makePostgresCouplesRepository } from "./postgres-couples-repository";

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

describeCouplesRepository("Postgres", async () => {
  await db.deleteFrom("couples").execute();
  return makePostgresCouplesRepository(db);
});
