import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { HouseholdId, MemberId } from "@kin/shared";
import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makePostgresMeetingSchedulesRepository } from "../scheduling/postgres-meeting-schedules-repository";
import { connectDatabase, makeMigrator, migrateToLatest, migrations, type Database } from "./database";

let container: StartedPostgreSqlContainer;
const opened: Kysely<Database>[] = [];

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
});

afterAll(async () => {
  await Promise.all(opened.map((db) => db.destroy()));
  await container?.stop();
});

let databases = 0;
const freshDatabase = async () => {
  const name = `migrations_${++databases}`;
  const admin = connectDatabase(container.getConnectionUri());
  await sql`create database ${sql.id(name)}`.execute(admin);
  await admin.destroy();

  const url = new URL(container.getConnectionUri());
  url.pathname = `/${name}`;
  const db = connectDatabase(url.toString());
  opened.push(db);
  return db;
};

const migrateTo = async (db: Kysely<Database>, name: string) => {
  const { error } = await makeMigrator(db).migrateTo(name);
  if (error) throw error;
};

const tableExists = async (db: Kysely<Database>, table: string) => {
  const { rows } = await sql<{ found: string | null }>`select to_regclass(${table}) as found`.execute(db);
  return rows[0]?.found !== null;
};

describe("migration 0002-sign-in", () => {
  it("upgrades a database that already holds Couples from the walking skeleton", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "0001-couples");
    await sql`insert into couples (id) values ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f')`.execute(db);
    await sql`insert into members (couple_id, position, name) values
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 0, 'Alex'),
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 1, 'Sam')`.execute(db);

    await migrateTo(db, "0002-sign-in");

    const couples = await sql<{ language: string }>`select language from couples`.execute(db);
    const members = await sql<{
      id: string;
      name: string;
      email: string | null;
      identity_provider: string | null;
    }>`select id, name, email, identity_provider from members order by position`.execute(db);
    expect(couples.rows.map(({ language }) => language)).toEqual(["en"]);
    expect(members.rows.map(({ name, email, identity_provider }) => ({ name, email, identity_provider })))
      .toEqual([
        { name: "Alex", email: null, identity_provider: null },
        { name: "Sam", email: null, identity_provider: null },
      ]);
    expect(new Set(members.rows.map(({ id }) => id)).size).toBe(2);
  });
});

describe("migration 202611011200-households", () => {
  it("keeps every Couple and Member from ticket 02 as a Household", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "0002-sign-in");
    await sql`insert into couples (id, language) values ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 'en')`.execute(db);
    await sql`insert into members (id, couple_id, position, name, email, identity_provider, identity_subject) values
      ('5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 0, 'Alex', null, 'apple', 'apple-alex'),
      ('6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e', '3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 1, 'Sam', 'sam@example.com', null, null)`.execute(db);

    await migrateToLatest(db);

    expect(
      await makePostgresHouseholdsRepository(db).findByIdentity({ provider: "apple", subject: "apple-alex" }),
    ).toEqual({
      id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
      language: "en",
      timeZone: "UTC",
      members: [
        {
          id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
          name: "Alex",
          identity: { provider: "apple", subject: "apple-alex" },
        },
        {
          id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
          name: "Sam",
          email: "sam@example.com",
        },
      ],
    });
    expect(await tableExists(db, "couples")).toBe(false);
  });
});

describe("migration 202611211600-household-time-zone", () => {
  it("gives each Household its Meeting Schedule's zone, and UTC to one with no schedule", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611211150-important-dates");
    await sql`insert into households (id, language) values
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 'en'),
      ('4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a', 'en')`.execute(db);
    await sql`insert into members (id, household_id, position, name, identity_provider, identity_subject) values
      ('5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 0, 'Alex', 'apple', 'apple-alex'),
      ('6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e', '3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 1, 'Sam', null, null),
      ('8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a', '4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a', 0, 'Jordan', 'apple', 'apple-jordan'),
      ('9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b', '4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a', 1, 'Riley', null, null)`.execute(db);
    const rule = {
      cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
      time: "19:00",
      timeZone: "Europe/London",
      firstOn: "2026-11-24",
    };
    await sql`insert into meeting_schedules
      (household_id, rule, changes, invite_sequence, invite_holders, invite_up_to_date) values
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', ${JSON.stringify(rule)}, '[]', 0, '[]', true)`.execute(db);

    await migrateToLatest(db);

    const households = makePostgresHouseholdsRepository(db);
    expect((await households.findByIdentity({ provider: "apple", subject: "apple-alex" }))?.timeZone).toBe(
      "Europe/London",
    );
    expect((await households.findByIdentity({ provider: "apple", subject: "apple-jordan" }))?.timeZone).toBe("UTC");
  });

  it("refuses a Household without a zone, and going down takes the zone away again", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611211600-household-time-zone");
    const withoutAZone = sql`insert into households (id, language) values ('1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', 'en')`;

    await expect(withoutAZone.execute(db)).rejects.toThrow('null value in column "time_zone"');

    await migrateTo(db, "202611211150-important-dates");
    await expect(withoutAZone.execute(db)).resolves.toBeDefined();
  });
});

describe("migration 202611211610-invite-time-zone", () => {
  it("records each schedule's invite as sent in the zone its stored rule carries", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611211600-household-time-zone");
    await sql`insert into households (id, language, time_zone) values
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 'en', 'Europe/London')`.execute(db);
    const rule = {
      cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
      time: "19:00",
      timeZone: "Europe/London",
      firstOn: "2026-11-24",
    };
    const holders = [{ address: "sam@example.com", name: "Sam" }];
    await sql`insert into meeting_schedules
      (household_id, rule, changes, invite_sequence, invite_holders, invite_up_to_date) values
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', ${JSON.stringify(rule)}, '[]', 3, ${JSON.stringify(holders)}, true)`.execute(
      db,
    );

    await migrateToLatest(db);

    expect(
      await makePostgresMeetingSchedulesRepository(db).find(HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f")),
    ).toEqual({
      householdId: "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f",
      recurrence: {
        rule: { cadence: rule.cadence, time: "19:00", firstOn: "2026-11-24" },
        changes: [],
      },
      invite: { sequence: 3, holders, upToDate: true, timeZone: "Europe/London" },
    });
  });
});

describe("the migrator", () => {
  const creatingTable = (table: string): Migration => ({
    up: async (db) => {
      await db.schema.createTable(table).addColumn("id", "integer").execute();
    },
  });

  it("applies a migration that lands after a later-named one has already run", async () => {
    const db = await freshDatabase();
    const later = { "209912312359-later-sibling": creatingTable("later_sibling") };
    const earlier = { "209912312358-earlier-sibling": creatingTable("earlier_sibling") };
    const first = await makeMigrator(db, { ...migrations, ...later }).migrateToLatest();
    if (first.error) throw first.error;

    const second = await makeMigrator(db, { ...migrations, ...later, ...earlier }).migrateToLatest();

    expect(second.error).toBeUndefined();
    expect(await tableExists(db, "earlier_sibling")).toBe(true);
  });
});

describe("the database's time limits", () => {
  const connectWith = (limits: { readonly statementMs: number; readonly answerMs: number }) => {
    const db = connectDatabase(container.getConnectionUri(), { connectMs: 5_000, ...limits });
    opened.push(db);
    return db;
  };

  it("cancels a statement that runs past its limit", async () => {
    const db = connectWith({ statementMs: 100, answerMs: 5_000 });

    await expect(sql`select pg_sleep(2)`.execute(db)).rejects.toMatchObject({ code: "57014" });
  });

  it("stops waiting for an answer the database doesn't send in time", async () => {
    const db = connectWith({ statementMs: 5_000, answerMs: 100 });

    await expect(sql`select pg_sleep(2)`.execute(db)).rejects.toThrow(/timeout/i);
  });

  it("answers the next statement after one it stopped waiting for", async () => {
    const db = connectWith({ statementMs: 5_000, answerMs: 100 });
    await expect(sql`select pg_sleep(2)`.execute(db)).rejects.toThrow(/timeout/i);

    const { rows } = await sql<{ answer: number }>`select 1 as answer`.execute(db);

    expect(rows).toEqual([{ answer: 1 }]);
  });

  it("keeps a later write out of a transaction it stopped waiting for", async () => {
    const observer = connectWith({ statementMs: 5_000, answerMs: 5_000 });
    await sql`create table answer_limit_writes (wrote text)`.execute(observer);
    const db = connectWith({ statementMs: 5_000, answerMs: 200 });
    const sleepPastTheRollbackToo = sql`select pg_sleep(1)`;
    await expect(
      db.transaction().execute(async (trx) => {
        await sql`insert into answer_limit_writes values ('inside the transaction')`.execute(trx);
        await sleepPastTheRollbackToo.execute(trx);
      }),
    ).rejects.toThrow(/timeout/i);
    const transactionHasWoken = sleepPastTheRollbackToo.execute(observer);
    await transactionHasWoken;

    await sql`insert into answer_limit_writes values ('after the transaction')`.execute(db);

    const { rows } = await sql<{ wrote: string }>`select wrote from answer_limit_writes`.execute(observer);
    expect(rows).toEqual([{ wrote: "after the transaction" }]);
  });
});
