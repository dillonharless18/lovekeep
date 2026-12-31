import { get, request, type IncomingMessage } from "node:http";
import { createServer } from "node:net";
import { json } from "node:stream/consumers";
import { setTimeout } from "node:timers/promises";
import { DEV_IDENTITY_TOKENS } from "@lovekeep/shared";
import { sql, type Kysely } from "kysely";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { makeMigrator, migrations, type Database } from "./postgres/database";
import { makeFreshDatabases } from "./testing/fresh-databases";
import { afterStart, EVERY_INTERFACE, MOST_API_STARTS, type StartOutcome } from "./testing/lost-port";
import { startEntryPoint } from "./testing/run-entry-point";
import { ENTRY_POINT_LIMIT_MS, INTEGRATION_TEST_LIMIT_MS } from "./testing/time-limits";

const LAST_MIGRATION = Object.keys(migrations).sort().at(-1);

const databases = makeFreshDatabases();
const PASSWORD = databases.password;
const started: ReturnType<typeof startEntryPoint>[] = [];

afterEach(async () => {
  for (const api of started) api.stop();
  await Promise.all(started.splice(0).map(({ exited }) => exited));
});

afterAll(databases.closeAll);

const LOOPBACK = "127.0.0.1";
const LISTENING = "listening on";
const LISTENING_ON = /listening on (\S+):\d+\n/;

const holdPort = ({ host = EVERY_INTERFACE, port: wanted = 0 } = {}) =>
  new Promise<{ readonly port: number; readonly release: () => Promise<void> }>((resolve, reject) => {
    const holder = createServer();
    holder.once("error", reject);
    holder.listen(wanted, host, () => {
      const address = holder.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      resolve({ port, release: () => new Promise((released) => holder.close(() => released())) });
    });
  });

const printPastTheReporter = (line: string) => process.stderr.write(`${line}\n`);

const freePort = async () => {
  const { port, release } = await holdPort();
  await release();
  return port;
};

type Adapters = "postgres" | "fakes";

type ApiRun = {
  readonly port: number;
  readonly databaseUrl: string;
  readonly adapters: Adapters;
  readonly drainSeconds?: number | undefined;
};

const startOn = ({ port, databaseUrl, adapters, drainSeconds }: ApiRun) => {
  const api = startEntryPoint("src/main.ts", [], {
    LOVEKEEP_ADAPTERS: adapters,
    PORT: String(port),
    DATABASE_URL: databaseUrl,
    APPLE_AUDIENCES: "app.lovekeep",
    AZURE_COMMUNICATION_CONNECTION_STRING: "endpoint=https://lovekeep.example.com/;accesskey=bWFkZS11cA==",
    LOVEKEEP_INVITE_SENDER_ADDRESS: "invites@lovekeep.example.com",
    LOVEKEEP_HASHING_KEY: "a-hashing-key-for-tests-only-0123",
    AZURE_STORAGE_CONNECTION_STRING:
      "DefaultEndpointsProtocol=https;AccountName=lovekeeptests;AccountKey=bWFkZS11cA==;EndpointSuffix=core.windows.net",
    ...(drainSeconds === undefined ? {} : { LOVEKEEP_SHUTDOWN_DRAIN_SECONDS: String(drainSeconds) }),
  });
  started.push(api);
  return { ...api, url: `http://${LOOPBACK}:${port}` };
};

// macOS lets a process listen on every interface while another holds the same port on loopback, and loopback requests
// then reach the other. Linux refuses the API's own listen instead, and would refuse this bind beside the API's too.
const loopbackHeldBesideTheApi = async (port: number) => {
  if (process.platform !== "darwin") return false;
  try {
    const { release } = await holdPort({ host: LOOPBACK, port });
    await release();
    return false;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EADDRINUSE") return true;
    throw error;
  }
};

const outcomeOf = async ({ exited, output }: ReturnType<typeof startOn>, port: number): Promise<StartOutcome> => {
  const settled = new AbortController();
  const untilListening = async () => {
    for (;;) {
      const host = LISTENING_ON.exec(output())?.[1];
      if (host) return { kind: "listening", host } as const;
      await setTimeout(50, undefined, { signal: settled.signal });
    }
  };
  try {
    const outcome = await Promise.race([exited.then((exit) => ({ kind: "exited", ...exit }) as const), untilListening()]);
    return outcome.kind === "exited"
      ? outcome
      : { ...outcome, loopbackHeld: await loopbackHeldBesideTheApi(port), output: output() };
  } finally {
    settled.abort();
  }
};

type ApiStart = {
  readonly adapters?: Adapters;
  readonly drainSeconds?: number;
  readonly portFor?: (start: number) => Promise<number>;
  readonly print?: (line: string) => unknown;
};

const settledApi = async (
  databaseUrl: string,
  { adapters = "postgres", drainSeconds, portFor = freePort, print = printPastTheReporter }: ApiStart = {},
) => {
  for (let start = 1; ; start += 1) {
    const port = await portFor(start);
    const api = startOn({ port, databaseUrl, adapters, drainSeconds });
    const outcome = await outcomeOf(api, port);
    const next = afterStart(outcome, { port, start });
    if (next.kind !== "start-again") return { api, outcome, next };
    api.stop();
    print(next.line);
  }
};

const startApi = async (databaseUrl: string, options?: ApiStart) => {
  const { api, next } = await settledApi(databaseUrl, options);
  if (next.kind === "failed") throw new Error(next.reason);
  return api;
};

const refusalToStart = async (databaseUrl: string, options?: ApiStart) => {
  const { api, outcome } = await settledApi(databaseUrl, options);
  if (outcome.kind === "listening") throw new Error(`The API started\n${api.output()}`);
  return outcome;
};

const linesOf = (api: Awaited<ReturnType<typeof startApi>>) => api.output().split("\n").filter(Boolean);

const appliedMigrations = async (db: Kysely<Database>) =>
  (await sql<{ name: string }>`select name from kysely_migration`.execute(db)).rows.map(({ name }) => name);

const closeOtherConnections = (db: Kysely<Database>) =>
  sql`select pg_terminate_backend(pid) from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid()`.execute(db);

const timeForEveryStart = { timeout: MOST_API_STARTS * ENTRY_POINT_LIMIT_MS + INTEGRATION_TEST_LIMIT_MS };

describe("the API on Postgres", timeForEveryStart, () => {
  it("refuses to start while a migration is pending, says to run migrate, and applies nothing", async () => {
    const { db, url } = await databases.createMigrated();
    await makeMigrator(db).migrateDown();

    const printed: string[] = [];
    const { exitCode, output } = await refusalToStart(url, { print: (line) => printed.push(line) });

    expect(printed).toEqual([]);
    expect(exitCode).toBe(1);
    expect(output).toContain(
      `The database is missing migrations this server needs (${LAST_MIGRATION}). Run "npm run migrate -w apps/api -- up"`,
    );
    expect(output).not.toContain(LISTENING);
    expect(output).not.toContain(PASSWORD);
    expect(await appliedMigrations(db)).not.toContain(LAST_MIGRATION);
  });

  it("refuses to start on an empty database and leaves it empty", async () => {
    const { db, url } = await databases.create();

    expect((await refusalToStart(url)).exitCode).toBe(1);

    expect(await db.introspection.getTables({ withInternalKyselyTables: true })).toEqual([]);
  });

  it("starts quietly on a database holding exactly its migrations, and answers its health check", async () => {
    const { db, url } = await databases.createMigrated();

    const api = await startApi(url);
    expect(linesOf(api)).toEqual([expect.stringContaining("Lovekeep API (postgres) listening on")]);
    expect((await fetch(`${api.url}/health`)).status).toBe(200);
  });

  it("starts on a database a newer release migrated, logging one line about it", async () => {
    const { db, url } = await databases.createMigrated();
    await sql`insert into kysely_migration (name, timestamp) values ('209912312359-newer', '2099-12-31T23:59:00.000Z')`.execute(db);

    expect(linesOf(await startApi(url))).toEqual([
      `The database holds 1 migration this server doesn't know: "209912312359-newer"`,
      expect.stringContaining("Lovekeep API (postgres) listening on"),
    ]);
  });

  it("keeps answering after Postgres closes its idle connections", async () => {
    const { db, url } = await databases.createMigrated();
    const api = await startApi(url);
    const statusForAnUnknownSession = async () =>
      (await fetch(`${api.url}/household`, { headers: { authorization: "Bearer nobody" } })).status;
    expect(await statusForAnUnknownSession()).toBe(401);

    await closeOtherConnections(db);

    await expect.poll(api.output, { timeout: 10_000 }).toContain("Database connection lost (error 57P01)");
    expect(await statusForAnUnknownSession()).toBe(401);
    expect(api.output()).not.toContain(PASSWORD);
  });

  it("is started again on a new port when another process holds the one it was given, saying so", async () => {
    const { url } = await databases.createMigrated();
    const held = await holdPort();
    const printed: string[] = [];

    const api = await startApi(url, {
      portFor: async (start) => (start === 1 ? held.port : freePort()),
      print: (line) => printed.push(line),
    }).finally(held.release);

    expect(printed).toEqual([`The API lost port ${held.port} to another process. Making start 2 of 3 on a new port.`]);
    expect((await fetch(`${api.url}/health`)).status).toBe(200);
  });

  it("is started again on a new port when another process holds the one it was given on loopback only", async () => {
    const { url } = await databases.createMigrated();
    const held = await holdPort({ host: LOOPBACK });
    const printed: string[] = [];

    const api = await startApi(url, {
      portFor: async (start) => (start === 1 ? held.port : freePort()),
      print: (line) => printed.push(line),
    }).finally(held.release);

    expect(printed).toEqual([expect.stringMatching(new RegExp(`port ${held.port} .*Making start 2 of 3 on a new port`))]);
    expect(await (await fetch(`${api.url}/health`)).json()).toEqual({ ok: true });
  });

  it("is given up on, with the reason, once its third port is held too", async () => {
    const { url } = await databases.createMigrated();
    const held = await holdPort();
    const printed: string[] = [];

    const { output } = await refusalToStart(url, {
      portFor: async () => held.port,
      print: (line) => printed.push(line),
    }).finally(held.release);

    expect(printed).toHaveLength(2);
    expect(output).toContain(`EADDRINUSE: address already in use ${EVERY_INTERFACE}:${held.port}`);
  });
});

it("starts an API that listens on loopback only once: it holds the port there itself", timeForEveryStart, async () => {
  const printed: string[] = [];

  const api = await startApi("", { adapters: "fakes", print: (line) => printed.push(line) });

  expect(printed).toEqual([]);
  expect(linesOf(api)).toEqual([expect.stringContaining(`listening on ${LOOPBACK}:`)]);
  expect(await (await fetch(`${api.url}/health`)).json()).toEqual({ ok: true });
});

const healthOverANewConnection = (url: string) =>
  new Promise<number | undefined>((resolve, reject) => {
    get(`${url}/health`, { agent: false }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).once("error", reject);
  });

const signInHeldBeforeItsBodyEnds = (url: string) => {
  const body = JSON.stringify({ provider: "apple", identityToken: DEV_IDENTITY_TOKENS.apple });
  const signIn = request(`${url}/sessions`, {
    method: "POST",
    agent: false,
    headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), expect: "100-continue" },
  });
  const failed = new Promise<never>((_resolve, reject) => signIn.once("error", reject));
  const answered = new Promise<IncomingMessage>((resolve) => signIn.once("response", resolve)).then(async (response) => ({
    status: response.statusCode,
    body: await json(response),
  }));
  const taken = new Promise<void>((resolve) => signIn.once("continue", resolve));
  signIn.flushHeaders();
  return {
    takenByTheApi: Promise.race([taken, failed]),
    answer: () => Promise.race([answered, failed]),
    sendBody: () => signIn.end(body),
  };
};

describe("the API told to stop", timeForEveryStart, () => {
  it("answers new connections for its drain time, whatever signals follow, then exits and refuses them", async () => {
    const drainSeconds = 2;
    const api = await startApi("", { adapters: "fakes", drainSeconds });

    const askedAt = performance.now();
    const elapsedMs = () => performance.now() - askedAt;
    api.askToStop();
    await expect.poll(api.output, { timeout: 10_000 }).toContain("Stop signal received");
    api.askToStop();
    const answers: unknown[] = [];
    do {
      answers.push(await healthOverANewConnection(api.url).catch((error: Error) => error.message));
      await setTimeout(50);
    } while (elapsedMs() < (drainSeconds * 1_000) / 2);
    const { exitCode } = await api.exited;

    expect(new Set(answers)).toEqual(new Set([200]));
    expect(exitCode).toBe(0);
    expect(linesOf(api)).toEqual([
      expect.stringContaining(LISTENING),
      "Stop signal received. Answering requests for 2 more seconds, then closing",
    ]);
    expect(elapsedMs()).toBeGreaterThanOrEqual(drainSeconds * 1_000);
    await expect(healthOverANewConnection(api.url)).rejects.toMatchObject({ code: "ECONNREFUSED" });
  });

  it("finishes answering a request still open when its drain time ends, then exits", async () => {
    const api = await startApi("", { adapters: "fakes", drainSeconds: 1 });
    const signIn = signInHeldBeforeItsBodyEnds(api.url);
    await signIn.takenByTheApi;

    api.askToStop();
    const refusal = () => healthOverANewConnection(api.url).catch((error: Error & { readonly code?: string }) => error.code);
    await expect.poll(refusal, { timeout: 10_000 }).toBe("ECONNREFUSED");
    signIn.sendBody();

    expect(await signIn.answer()).toEqual({ status: 200, body: { sessionToken: expect.any(String) } });
    expect((await api.exited).exitCode).toBe(0);
  });

  it("stops at once when it's given no drain time", async () => {
    const api = await startApi("", { adapters: "fakes" });

    const askedAt = performance.now();
    api.askToStop();
    const { exitCode } = await api.exited;

    expect(exitCode).toBe(0);
    expect(performance.now() - askedAt).toBeLessThan(10_000);
    expect(linesOf(api)).toEqual([expect.stringContaining(LISTENING), "Stop signal received. Closing"]);
  });
});
