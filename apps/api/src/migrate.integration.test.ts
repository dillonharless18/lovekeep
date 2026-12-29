import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrations, type Database } from "./postgres/database";
import { makeFreshDatabases } from "./testing/fresh-databases";
import { runEntryPoint } from "./testing/run-entry-point";

const names = Object.keys(migrations).sort();
const last = names.at(-1);
const addsRequestWindows = "202612291200-request-windows";
const beforeRequestWindows = "202612271615-topic-private-since";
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

const pretendANewerReleaseMigrated = (db: Kysely<Database>) =>
  sql`insert into kysely_migration (name, timestamp) values ('209912312359-newer', '2099-12-31T23:59:00.000Z')`.execute(db);

describe("the migrate command", () => {
  it("brings an empty database to the latest, then finds nothing left to do", async () => {
    const { db, url } = await databases.create();

    expect(await migrate(url, "up")).toEqual({ exitCode: 0, lines: names.map((name) => `Applied ${name}`) });
    expect(await tables(db)).toContain("request_windows");

    expect(await migrate(url, "up")).toEqual({ exitCode: 0, lines: ["Nothing to apply."] });
  });

  it("takes the last migration down, or every one after a named migration, and back up", async () => {
    const { db, url } = await databases.create();
    await migrate(url, "up");

    expect(await migrate(url, "down")).toEqual({ exitCode: 0, lines: [`Took down ${last}`] });
    expect((await migrate(url, "status")).lines).toEqual(names.map((name) => `${name === last ? "pending" : "applied"}  ${name}`));
    expect(await migrate(url, "up")).toEqual({ exitCode: 0, lines: [`Applied ${last}`] });

    const after = names.slice(names.indexOf(beforeRequestWindows) + 1);
    expect(await migrate(url, "down", beforeRequestWindows)).toEqual({
      exitCode: 0,
      lines: after.toReversed().map((name) => `Took down ${name}`),
    });
    expect(await tables(db)).not.toContain("request_windows");
    expect(await migrate(url, "up")).toEqual({ exitCode: 0, lines: after.map((name) => `Applied ${name}`) });
    expect(await tables(db)).toContain("request_windows");
  });

  it("refuses to go down to a migration that isn't applied, rather than going up to it", async () => {
    const { url } = await databases.create();
    await migrate(url, "up");
    await migrate(url, "down");

    expect(await migrate(url, "down", String(last))).toEqual({
      exitCode: 1,
      lines: [`Nothing was changed: ${last} isn't an applied migration.`],
    });
    expect((await migrate(url, "status")).lines.at(-1)).toBe(`pending  ${last}`);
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
    expect(await migrate(url, "down")).toEqual(refused);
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
