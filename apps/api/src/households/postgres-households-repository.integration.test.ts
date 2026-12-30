import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import type { Database } from "../postgres/database";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { describeHouseholdsRepository } from "./households-repository.shared-suite";
import { makePostgresHouseholdsRepository } from "./postgres-households-repository";

const databases = makeFreshDatabases();
let db: Kysely<Database>;

beforeAll(async () => {
  ({ db } = await databases.createMigrated());
});

afterAll(databases.closeAll);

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
