import { createServer } from "node:net";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql, type Kysely } from "kysely";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { makeMigrator, migrateToLatest, migrations, type Database } from "./postgres/database";
import { makeFreshDatabases } from "./testing/fresh-databases";
import { startEntryPoint } from "./testing/run-entry-point";

const PASSWORD = "a-password-no-output-may-show";
const LAST_MIGRATION = Object.keys(migrations).sort().at(-1);

let container: StartedPostgreSqlContainer;
const databases = makeFreshDatabases(() => container.getConnectionUri());
const started: ReturnType<typeof startEntryPoint>[] = [];

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").withPassword(PASSWORD).start();
});

afterEach(async () => {
  for (const api of started) api.stop();
  await Promise.all(started.splice(0).map(({ exited }) => exited));
});

afterAll(async () => {
  await databases.closeAll();
  await container?.stop();
});

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });

const startApi = async (databaseUrl: string) => {
  const port = await freePort();
  const api = startEntryPoint("src/main.ts", [], {
    LOVEKEEP_ADAPTERS: "postgres",
    PORT: String(port),
    DATABASE_URL: databaseUrl,
    APPLE_AUDIENCES: "app.lovekeep",
    AZURE_COMMUNICATION_CONNECTION_STRING: "endpoint=https://lovekeep.example.com/;accesskey=bWFkZS11cA==",
    LOVEKEEP_INVITE_SENDER_ADDRESS: "invites@lovekeep.example.com",
    LOVEKEEP_INVITE_LEDGER_KEY: "an-invite-ledger-key-for-tests-only",
    AZURE_STORAGE_CONNECTION_STRING:
      "DefaultEndpointsProtocol=https;AccountName=lovekeeptests;AccountKey=bWFkZS11cA==;EndpointSuffix=core.windows.net",
  });
  started.push(api);
  return { ...api, url: `http://127.0.0.1:${port}` };
};

const outputOnceListening = async (api: Awaited<ReturnType<typeof startApi>>) => {
  await expect.poll(api.output, { timeout: 50_000 }).toContain("listening on");
  return api.output().split("\n").filter(Boolean);
};

const appliedMigrations = async (db: Kysely<Database>) =>
  (await sql<{ name: string }>`select name from kysely_migration`.execute(db)).rows.map(({ name }) => name);

const closeOtherConnections = (db: Kysely<Database>) =>
  sql`select pg_terminate_backend(pid) from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid()`.execute(db);

describe("the API on Postgres", () => {
  it("refuses to start while a migration is pending, says to run migrate, and applies nothing", async () => {
    const { db, url } = await databases.create();
    await migrateToLatest(db);
    await makeMigrator(db).migrateDown();

    const { exitCode, output } = await (await startApi(url)).exited;

    expect(exitCode).toBe(1);
    expect(output).toContain(
      `The database is missing migrations this server needs (${LAST_MIGRATION}). Run "npm run migrate -w apps/api -- up"`,
    );
    expect(output).not.toContain("listening on");
    expect(output).not.toContain(PASSWORD);
    expect(await appliedMigrations(db)).not.toContain(LAST_MIGRATION);
  });

  it("refuses to start on an empty database and leaves it empty", async () => {
    const { db, url } = await databases.create();

    expect((await (await startApi(url)).exited).exitCode).toBe(1);

    expect(await db.introspection.getTables({ withInternalKyselyTables: true })).toEqual([]);
  });

  it("starts quietly on a database holding exactly its migrations, and answers its health check", async () => {
    const { db, url } = await databases.create();
    await migrateToLatest(db);

    const api = await startApi(url);
    expect(await outputOnceListening(api)).toEqual([expect.stringContaining("Lovekeep API (postgres) listening on")]);
    expect((await fetch(`${api.url}/health`)).status).toBe(200);
  });

  it("starts on a database a newer release migrated, logging one line about it", async () => {
    const { db, url } = await databases.create();
    await migrateToLatest(db);
    await sql`insert into kysely_migration (name, timestamp) values ('209912312359-newer', '2099-12-31T23:59:00.000Z')`.execute(db);

    expect(await outputOnceListening(await startApi(url))).toEqual([
      `The database holds 1 migration this server doesn't know: "209912312359-newer"`,
      expect.stringContaining("Lovekeep API (postgres) listening on"),
    ]);
  });

  it("keeps answering after Postgres closes its idle connections", async () => {
    const { db, url } = await databases.create();
    await migrateToLatest(db);
    const api = await startApi(url);
    await outputOnceListening(api);
    const statusForAnUnknownSession = async () =>
      (await fetch(`${api.url}/household`, { headers: { authorization: "Bearer nobody" } })).status;
    expect(await statusForAnUnknownSession()).toBe(401);

    await closeOtherConnections(db);

    await expect.poll(api.output, { timeout: 10_000 }).toContain("Database connection lost (error 57P01)");
    expect(await statusForAnUnknownSession()).toBe(401);
    expect(api.output()).not.toContain(PASSWORD);
  });
});
