import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeMigrator, migrateToLatest, migrations, type Database } from "./postgres/database";
import { underMigrationLock } from "./postgres/migration-lock";
import { makeFreshDatabases } from "./testing/fresh-databases";
import { runEntryPoint } from "./testing/run-entry-point";

const names = Object.keys(migrations).sort();
const [last = "", secondToLast = ""] = names.toReversed();
const first = "0001-couples";
const addsRequestWindows = "202612291200-request-windows";
const beforeRequestWindows = "202612271615-topic-private-since";
const twoBeforeRequestWindows = "202612262200-meeting-upload-recording-number";
const PASSWORD = "a-password-no-output-may-show";

let container: StartedPostgreSqlContainer;
const databases = makeFreshDatabases(() => container.getConnectionUri());

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").withPassword(PASSWORD).start();
});

afterAll(async () => {
  await databases.closeAll();
  await container?.stop();
});

const migrate = async (url: string, ...args: string[]) => {
  const { exitCode, output } = await runEntryPoint("src/migrate.ts", args, { DATABASE_URL: url });
  return { exitCode, lines: output.split("\n").filter(Boolean) };
};

const tables = async (db: Kysely<Database>) => (await db.introspection.getTables({ withInternalKyselyTables: true })).map(({ name }) => name);

const advisoryLocksWaitedFor = async (db: Kysely<Database>) => {
  const { rows } = await sql<{ waiting: number }>`select count(*)::int as waiting from pg_locks
    where locktype = 'advisory' and not granted
      and database = (select oid from pg_database where datname = current_database())`.execute(db);
  return rows[0]?.waiting;
};

const statusOf = async (url: string) => (await migrate(url, "status")).lines;

const appliedOnce = async () => {
  const database = await databases.create();
  await migrateToLatest(database.db);
  return database;
};

const previewOf = (keep: string, takesDown: readonly string[]) => ({
  exitCode: 1,
  lines: [
    "Nothing was changed. This would take down, in this order:",
    ...takesDown.map((name) => `  ${name}`),
    "What was stored in what they added can be lost. To go ahead:",
    `  migrate down ${keep} --yes`,
  ],
});

const whileATableIsRead = (db: Kysely<Database>, during: () => Promise<void>) =>
  db.transaction().execute(async (trx) => {
    await trx.selectFrom("request_windows").selectAll().execute();
    await during();
  });

const pretendANewerReleaseMigrated = (db: Kysely<Database>) =>
  sql`insert into kysely_migration (name, timestamp) values ('209912312359-newer', '2099-12-31T23:59:00.000Z')`.execute(db);

describe("the migrate command", () => {
  it("brings an empty database to the latest, then finds nothing left to do", async () => {
    const { db, url } = await databases.create();

    expect(await migrate(url, "up")).toEqual({ exitCode: 0, lines: names.map((name) => `Applied ${name}`) });
    expect(await tables(db)).toContain("request_windows");

    expect(await migrate(url, "up")).toEqual({ exitCode: 0, lines: ["Nothing to apply."] });
  });

  it("shows what a named down would take, then takes exactly that down, and back up", async () => {
    const { db, url } = await appliedOnce();
    const after = names.slice(names.indexOf(beforeRequestWindows) + 1);
    const newestFirst = after.toReversed();
    const before = await statusOf(url);

    expect(await migrate(url, "down", beforeRequestWindows)).toEqual(previewOf(beforeRequestWindows, newestFirst));
    expect(await statusOf(url)).toEqual(before);

    expect(await migrate(url, "down", beforeRequestWindows, "--yes")).toEqual({
      exitCode: 0,
      lines: newestFirst.map((name) => `Took down ${name}`),
    });
    expect(await tables(db)).not.toContain("request_windows");
    expect(await migrate(url, "down", beforeRequestWindows, "--yes")).toEqual({ exitCode: 0, lines: ["Nothing to take down."] });

    expect(await migrate(url, "up")).toEqual({ exitCode: 0, lines: after.map((name) => `Applied ${name}`) });
    expect(await tables(db)).toContain("request_windows");
  });

  it("only shows what a down without a name would take, even with --yes", async () => {
    const { url } = await appliedOnce();
    const before = await statusOf(url);

    expect(await migrate(url, "down")).toEqual(previewOf(secondToLast, [last]));
    expect(await migrate(url, "down", "--yes")).toEqual(previewOf(secondToLast, [last]));
    expect(await statusOf(url)).toEqual(before);
  });

  it("never takes the first migration down", async () => {
    const { url } = await appliedOnce();
    await migrate(url, "down", first, "--yes");

    expect(await migrate(url, "down", "--yes")).toEqual({
      exitCode: 1,
      lines: [`Nothing was changed: ${first} is the only applied migration, and migrate always keeps the first.`],
    });
    expect((await statusOf(url))[0]).toBe(`applied  ${first}`);
  });

  it("goes by the order migrations were applied in, in status, the preview and down", async () => {
    const { db, url } = await appliedOnce();
    await sql`update kysely_migration set timestamp = '2099-12-31T23:59:00.000Z' where name = ${beforeRequestWindows}`.execute(db);

    expect((await statusOf(url)).at(-1)).toBe(`applied  ${beforeRequestWindows}`);
    expect(await migrate(url, "down")).toEqual(previewOf(last, [beforeRequestWindows]));
    expect(await migrate(url, "down", last, "--yes")).toEqual({ exitCode: 0, lines: [`Took down ${beforeRequestWindows}`] });
  });

  it("decides after waiting for another migrate to finish, so a down never goes up", async () => {
    const { db, url } = await appliedOnce();

    const { waiting } = await underMigrationLock(db, async (other) => {
      const waiting = migrate(url, "down", beforeRequestWindows, "--yes");
      await expect.poll(() => advisoryLocksWaitedFor(db), { timeout: 20_000 }).toBe(1);
      const { error } = await makeMigrator(other).migrateTo(twoBeforeRequestWindows);
      if (error) throw error;
      return { waiting };
    });

    expect(await waiting).toEqual({
      exitCode: 1,
      lines: [`Nothing was changed: ${beforeRequestWindows} isn't an applied migration.`],
    });
    expect((await statusOf(url)).filter((line) => line.startsWith("applied")).at(-1)).toBe(`applied  ${twoBeforeRequestWindows}`);
  });

  it("says another migrate is running when it can't get the lock in time, and changes nothing", async () => {
    const { db, url } = await databases.create();

    const refused = await underMigrationLock(db, () => migrate(url, "up"));

    expect(refused).toEqual({
      exitCode: 1,
      lines: ["Nothing was changed: another migrate is still running. Run it again when that one has ended."],
    });
    expect(await tables(db)).toEqual([]);
  });

  it("lets Postgres end a run that goes silent, inside or outside a transaction, and only while it holds the lock", async () => {
    const { db } = await databases.create();
    const silenceAllowed = async (connection: Kysely<Database>) =>
      (await sql`select current_setting('idle_session_timeout') as outside,
        current_setting('idle_in_transaction_session_timeout') as inside`.execute(connection)).rows[0];

    expect(await underMigrationLock(db, silenceAllowed)).toEqual({ outside: "30s", inside: "30s" });
    expect(await silenceAllowed(db)).toEqual({ outside: "0", inside: "0" });
  });

  it("passes on a bug in the locked work as it is", async () => {
    const { db } = await databases.create();
    const bug = new TypeError("a bug");

    await expect(underMigrationLock(db, () => Promise.reject(bug))).rejects.toBe(bug);
  });

  it("gives up on a table in use after 2 seconds, leaving everything as it was", async () => {
    const { db, url } = await appliedOnce();

    await whileATableIsRead(db, async () => {
      expect(await migrate(url, "down", beforeRequestWindows, "--yes")).toEqual({
        exitCode: 1,
        lines: [
          `Migration ${addsRequestWindows} waited 2 seconds for a table in use. Everything this run did was rolled back. Run it again.`,
        ],
      });
    });

    expect(await tables(db)).toContain("request_windows");
  });

  it("says one useful line when its connection dies, and dumps no client", async () => {
    const { db, url } = await appliedOnce();
    const endTheWaitingRun = async () =>
      (
        await sql`select pg_terminate_backend(pid) from pg_stat_activity
          where wait_event_type = 'Lock' and datname = current_database()`.execute(db)
      ).rows.length;

    await whileATableIsRead(db, async () => {
      const running = migrate(url, "down", beforeRequestWindows, "--yes");
      await expect.poll(endTheWaitingRun, { timeout: 20_000, interval: 20 }).toBe(1);

      expect(await running).toEqual({
        exitCode: 1,
        lines: [expect.stringMatching(/^Migrating stopped \(.+\)\. Run migrate status to see what is applied\.$/)],
      });
    });
  });

  it("tells an empty database's status without writing to it", async () => {
    const { db, url } = await databases.create();

    expect(await migrate(url, "status")).toEqual({ exitCode: 0, lines: names.map((name) => `pending  ${name}`) });
    expect(await tables(db)).toEqual([]);
  });

  it("leaves a database that a newer release migrated alone, naming what it doesn't know", async () => {
    const { db, url } = await databases.create();
    await migrate(url, "up");
    await pretendANewerReleaseMigrated(db);

    const refused = {
      exitCode: 1,
      lines: [
        "Nothing was changed: the database holds migrations this code doesn't know (209912312359-newer). Run migrate from the newer code.",
      ],
    };
    expect(await migrate(url, "up")).toEqual(refused);
    expect(await migrate(url, "down", first, "--yes")).toEqual(refused);
    expect((await migrate(url, "status")).lines.at(-1)).toBe("unknown  209912312359-newer");
  });

  it("names a migration that fails, rolls the whole run back and shows no secret", async () => {
    const { db, url } = await databases.create();
    await sql`create table request_windows (in_the_way integer)`.execute(db);

    const failed = await migrate(url, "up");

    expect(failed).toEqual({
      exitCode: 1,
      lines: [`Migration ${addsRequestWindows} failed (error 42P07). Everything this run did was rolled back.`],
    });
    expect((await migrate(url, "status")).lines).toEqual(names.map((name) => `pending  ${name}`));
  });

  it.each([
    { name: "a wrong password", breaking: (url: string) => url.replace(PASSWORD, `${PASSWORD}-wrong`), reason: "error 28P01" },
    { name: "a malformed address", breaking: (url: string) => url.replace(/:\d+\//, ":not-a-port/"), reason: "TypeError ERR_INVALID_URL" },
  ])("fails on $name without showing the connection string or password", async ({ breaking, reason }) => {
    const { exitCode, output } = await runEntryPoint("src/migrate.ts", ["up"], {
      DATABASE_URL: breaking(container.getConnectionUri()),
    });

    expect(exitCode).toBe(1);
    expect(output).toContain(`Can't read which migrations the database holds (${reason})`);
    expect(output).not.toContain(PASSWORD);
    expect(output).not.toContain("postgres://");
  });

  it("needs DATABASE_URL, and explains itself when asked for something else", async () => {
    const unset = await runEntryPoint("src/migrate.ts", ["up"], {});
    expect([unset.exitCode, unset.output.includes("DATABASE_URL is required")]).toEqual([1, true]);

    const sideways = await migrate(container.getConnectionUri(), "sideways");
    expect([sideways.exitCode, sideways.lines[0]]).toEqual([1, "Usage: migrate <command>"]);
  });
});
