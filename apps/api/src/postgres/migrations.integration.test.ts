import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql, type Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectDatabase, migrateToLatest, migrations, type Database } from "./database";

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  db = connectDatabase(container.getConnectionUri());
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

describe("migration 0002-sign-in", () => {
  it("upgrades a database that already holds Couples from the walking skeleton", async () => {
    const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
    const toSkeleton = await migrator.migrateTo("0001-couples");
    if (toSkeleton.error) throw toSkeleton.error;
    // Rows in the skeleton's shape: Members keyed by Couple and position.
    await sql`insert into couples (id) values ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f')`.execute(db);
    await sql`insert into members (couple_id, position, name) values
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 0, 'Alex'),
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 1, 'Sam')`.execute(db);

    await migrateToLatest(db);

    const couple = await db.selectFrom("couples").selectAll().executeTakeFirstOrThrow();
    const members = await db.selectFrom("members").selectAll().orderBy("position").execute();
    expect(couple.language).toBe("en");
    expect(members.map(({ name, email, identity_provider }) => ({ name, email, identity_provider })))
      .toEqual([
        { name: "Alex", email: null, identity_provider: null },
        { name: "Sam", email: null, identity_provider: null },
      ]);
    // Every existing Member got its own id.
    expect(new Set(members.map(({ id }) => id)).size).toBe(2);
  });
});
