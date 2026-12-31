import { createHmac } from "node:crypto";
import type { HTTPMethods, RouteOptions } from "fastify";
import { sql, type Kysely } from "kysely";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { buildServer, SIGN_IN_ATTEMPTS_PER_MINUTE, type ServerDeps } from "../http/server";
import type { Database } from "../postgres/database";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { alexAndSamLinked, alexIdentity } from "../testing/households";
import { postgresApiSettings } from "../testing/postgres-api-settings";
import { storeHouseholds } from "../testing/postgres-households";
import { readConfig } from "./config";
import { makeFakeMachine } from "./fake-machine";
import { composeWithFakes } from "./fakes";
import { composeWithPostgres } from "./postgres";

const NOTHING_LISTENS_HERE = "https://127.0.0.1:1/";
const ADDRESS = "198.51.100.1";
const ANOTHER_ADDRESS = "198.51.100.2";
const ANY_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";

const databases = makeFreshDatabases();
let stopAll: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(stopAll.map((stop) => stop()));
  stopAll = [];
});

afterAll(databases.closeAll);

const configFor = (databaseUrl: string) => {
  const config = readConfig(
    {
      ...postgresApiSettings,
      DATABASE_URL: databaseUrl,
      AZURE_COMMUNICATION_CONNECTION_STRING: `endpoint=${NOTHING_LISTENS_HERE};accesskey=bWFkZS11cA==`,
    },
    makeFakeMachine(),
  );
  if (config.adapters !== "postgres") throw new Error("These tests are about the Postgres root");
  return config;
};

const startOn = async (databaseUrl: string) => {
  const config = configFor(databaseUrl);
  const composition = await composeWithPostgres(config);
  const server = buildServer(composition, { callerAddressSource: config.callerAddressSource });
  let stopping: Promise<void> | undefined;
  const stop = () => (stopping ??= server.close().then(composition.close));
  stopAll.push(stop);
  const trySigningInFrom = (remoteAddress: string) => server.inject({ method: "POST", url: "/sessions", remoteAddress });
  return { composition, server, stop, trySigningInFrom };
};

const hashedUnderTheConfiguredKey = (text: string) =>
  createHmac("sha256", postgresApiSettings.LOVEKEEP_HASHING_KEY).update(text).digest("base64url");

const otherConnections = async (db: Kysely<Database>) => {
  const { rows } = await sql<{ pid: number }>`select pid from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid()`.execute(db);
  return rows.length;
};

const routesOf = async (deps: ServerDeps) => {
  const server = buildServer(deps, { callerAddressSource: { kind: "socket" } });
  const routes: string[] = [];
  server.addHook("onRoute", ({ method, url }: RouteOptions) => {
    routes.push(...[method].flat().map((each) => `${each} ${url}`));
  });
  await server.ready();
  await server.close();
  return routes;
};

const householdInviteRoutes = async () => {
  const { householdInvites, ...everythingElse } = composeWithFakes({ audioSlotOrigin: () => "http://192.0.2.10:3000" });
  if (!householdInvites) throw new Error("The all-fakes root serves Household invites");
  const others = await routesOf(everythingElse);
  return (await routesOf({ ...everythingElse, householdInvites })).filter((route) => !others.includes(route));
};

describe("the API composed on Postgres", () => {
  it("refuses the eleventh sign-in try from one address, on a second copy too, and stores only the address's keyed hash", async () => {
    const { db, url } = await databases.createMigrated();
    const first = await startOn(url);
    const second = await startOn(url);

    for (let i = 0; i < SIGN_IN_ATTEMPTS_PER_MINUTE; i++) expect((await first.trySigningInFrom(ADDRESS)).statusCode).toBe(400);

    expect((await first.trySigningInFrom(ADDRESS)).statusCode).toBe(429);
    expect((await second.trySigningInFrom(ADDRESS)).statusCode).toBe(429);
    expect(await db.selectFrom("request_windows").selectAll().execute()).toEqual([
      {
        key_hash: hashedUnderTheConfiguredKey(`request-window\nsign-in:${ADDRESS}`),
        requests: SIGN_IN_ATTEMPTS_PER_MINUTE + 2,
        resets_at: expect.any(Date),
      },
    ]);
  });

  it("stores only the keyed hash of who sent a calendar invite", async () => {
    const { db, url } = await databases.createMigrated();
    await storeHouseholds(db, [alexAndSamLinked]);
    const { composition } = await startOn(url);

    const saved = await composition.scheduling.setScheduleFor(alexIdentity, {
      cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
      time: "19:00",
    });

    expect(saved).toMatchObject({ ok: true, value: { invites: "not-sent" } });
    expect(await db.selectFrom("invite_sends").selectAll().execute()).toEqual([
      {
        id: expect.any(String),
        identity_hash: hashedUnderTheConfiguredKey(`${alexIdentity.provider}\n${alexIdentity.subject}`),
        at: expect.any(Date),
        recipients: 2,
      },
    ]);
  });

  it("refuses a new address, logging one line, once requests can't be counted", async () => {
    const { db, url } = await databases.createMigrated();
    const { trySigningInFrom } = await startOn(url);
    expect((await trySigningInFrom(ADDRESS)).statusCode).toBe(400);
    await db.schema.dropTable("request_windows").execute();
    // A spy, because the log line is the only report of the failure and no state holds it.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const refused = await trySigningInFrom(ANOTHER_ADDRESS);
    const lines = logged.mock.calls;
    logged.mockRestore();

    expect([refused.statusCode, refused.json()]).toEqual([500, { error: "internal" }]);
    expect(lines).toEqual([["Request refused, its limit can't be counted: error"]]);
  });

  it("serves no Household invite route", async () => {
    const { url } = await databases.createMigrated();
    const { server } = await startOn(url);
    const inviteRoutes = await householdInviteRoutes();
    const answerTo = async (route: string) => {
      const [method, path = ""] = route.split(" ");
      const { statusCode } = await server.inject({ method: method as HTTPMethods, url: path.replace(":id", ANY_ID) });
      return `${route} ${statusCode}`;
    };

    expect(inviteRoutes).toContain("POST /household/invite");
    expect(await answerTo("GET /household")).toBe("GET /household 401");
    expect(await Promise.all(inviteRoutes.map(answerTo))).toEqual(inviteRoutes.map((route) => `${route} 404`));
  });

  it("closes every database connection it opened", async () => {
    const { db, url } = await databases.createMigrated();
    const { stop, trySigningInFrom } = await startOn(url);
    await trySigningInFrom(ADDRESS);
    expect(await otherConnections(db)).toBeGreaterThan(0);

    await stop();

    await expect.poll(() => otherConnections(db), { timeout: 5_000 }).toBe(0);
  });
});
