import { createHmac } from "node:crypto";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { createServer, type AddressInfo } from "node:net";
import { HouseholdView, type LoveLanguages } from "@lovekeep/shared";
import type { FastifyInstance, HTTPMethods } from "fastify";
import { sql, type Kysely } from "kysely";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { buildServer, SIGN_IN_ATTEMPTS_PER_MINUTE, type ServerDeps } from "../http/server";
import type { Database } from "../postgres/database";
import { makePostgresSessionsRepository } from "../sessions/postgres-sessions-repository";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { alexAndSamLinked, alexId, alexIdentity } from "../testing/households";
import { postgresApiSettings } from "../testing/postgres-api-settings";
import { storeHouseholds } from "../testing/postgres-households";
import { readConfig } from "./config";
import { makeFakeMachine } from "./fake-machine";
import { composeWithFakes } from "./fakes";
import { composeWithPostgres } from "./postgres";

const ADDRESS = "198.51.100.1";
const ANOTHER_ADDRESS = "198.51.100.2";
const ANY_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";
const CURRENT_INVITE_ROUTES = [
  "POST /household/invite",
  "GET /household/invite",
  "DELETE /household/invite",
  "POST /household/invite/waiting-join/:id/confirm",
  "POST /household/invite/waiting-join/:id/decline",
  "POST /waiting-join",
  "GET /waiting-join",
  "DELETE /waiting-join",
];
const EVERY_ROUTE_SERVED_EACH_ADDED_ON_PURPOSE = [
  "GET /health",
  "POST /sessions",
  "GET /household",
  "POST /household",
  "PATCH /household",
  "PUT /household/members/:id/love-languages",
  "POST /household/leave",
  "DELETE /household",
  "GET /topics",
  "POST /topics",
  "PUT /topics/order",
  "PATCH /topics/:id",
  "DELETE /topics/:id",
  "GET /agenda",
  "GET /meeting-schedule",
  "PUT /meeting-schedule",
  "PUT /meeting-schedule/occurrences/:occurrence",
  "POST /meetings",
  "GET /meetings",
  "GET /meetings/:id",
  "GET /meetings/:id/summary",
  "GET /meetings/:id/transcript",
  "PUT /meetings/:id/consent",
  "PUT /meetings/:id/reveal",
  "POST /meetings/:id/upload-slot",
  "PUT /meetings/:id/upload",
  "POST /meetings/:id/end",
  "POST /meetings/:id/discard-recording",
  "POST /meetings/:id/retry",
  "GET /action-items",
  "POST /action-items",
  "PUT /action-items/:id",
  "DELETE /action-items/:id",
  "PUT /action-items/:id/owner",
  "PUT /action-items/:id/done",
  "DELETE /action-items/:id/done",
  "GET /important-dates",
  "POST /important-dates",
  "PUT /important-dates/:id",
  "DELETE /important-dates/:id",
  "POST /device-tokens",
  "POST /device-tokens/unregister",
  "GET /household/export",
];

const databases = makeFreshDatabases();
let stopAll: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(stopAll.map((stop) => stop()));
  stopAll = [];
});

afterAll(databases.closeAll);

const startEmailServiceWithoutTls = async () => {
  const service = createServer((socket) => {
    socket.on("error", () => {});
    socket.resume();
    socket.end("this is not TLS\r\n");
  });
  await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
  stopAll.push(() => new Promise((resolve) => service.close(() => resolve())));
  return `https://127.0.0.1:${(service.address() as AddressInfo).port}/`;
};

const configFor = (databaseUrl: string, settings: Readonly<Record<string, string>>) => {
  const config = readConfig(
    {
      ...postgresApiSettings,
      ...settings,
      DATABASE_URL: databaseUrl,
    },
    makeFakeMachine(),
  );
  if (config.adapters !== "postgres") throw new Error("These tests are about the Postgres root");
  return config;
};

const buildServerRecordingRoutes = (...args: Parameters<typeof buildServer>) => {
  const routes: string[] = [];
  const recordRoutes = (message: unknown) => {
    const { fastify } = message as { readonly fastify: FastifyInstance };
    fastify.addHook("onRoute", ({ method, url }) => {
      routes.push(...[method].flat().map((each) => `${each} ${url}`));
    });
  };
  subscribe("fastify.initialization", recordRoutes);
  try {
    return { server: buildServer(...args), routes };
  } finally {
    unsubscribe("fastify.initialization", recordRoutes);
  }
};

const startOn = async (databaseUrl: string, settings: Readonly<Record<string, string>> = {}) => {
  const config = configFor(databaseUrl, settings);
  const composition = await composeWithPostgres(config);
  const { server, routes } = buildServerRecordingRoutes(composition, {
    callerAddressSource: config.callerAddressSource,
    extraRoutes: composition.extraRoutes,
  });
  let stopping: Promise<void> | undefined;
  const stop = () => (stopping ??= server.close().then(composition.close));
  stopAll.push(stop);
  const trySigningInFrom = (remoteAddress: string) => server.inject({ method: "POST", url: "/sessions", remoteAddress });
  return { composition, server, routes, stop, trySigningInFrom };
};

const hashedUnderTheConfiguredKey = (text: string) =>
  createHmac("sha256", postgresApiSettings.LOVEKEEP_HASHING_KEY).update(text).digest("base64url");

const otherConnections = async (db: Kysely<Database>) => {
  const { rows } = await sql<{ pid: number }>`select pid from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid()`.execute(db);
  return rows.length;
};

// Spies, because what the server prints is the behaviour under test and no state holds it.
const printedDuring = async (act: () => Promise<unknown>) => {
  const printed: unknown[][] = [];
  const spies = [
    ...(["debug", "error", "info", "log", "warn"] as const).map((stream) =>
      vi.spyOn(console, stream).mockImplementation((...line) => void printed.push([`console.${stream}`, ...line])),
    ),
    ...(["stdout", "stderr"] as const).map((stream) =>
      vi.spyOn(process[stream], "write").mockImplementation((text) => {
        printed.push([stream, String(text)]);
        return true;
      }),
    ),
  ];
  try {
    await act();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return printed;
};

const routesOf = async (deps: ServerDeps) => {
  const { server, routes } = buildServerRecordingRoutes(deps, { callerAddressSource: { kind: "socket" } });
  await server.ready();
  await server.close();
  return routes;
};

const withoutAutomaticHeadRoutes = (routes: readonly string[]) =>
  routes.filter((route) => !(route.startsWith("HEAD ") && routes.includes(route.replace("HEAD", "GET"))));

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
    const endpoint = await startEmailServiceWithoutTls();
    const { composition } = await startOn(url, {
      AZURE_COMMUNICATION_CONNECTION_STRING: `endpoint=${endpoint};accesskey=bWFkZS11cA==`,
    });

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

    const printed = await printedDuring(async () => {
      const refused = await trySigningInFrom(ANOTHER_ADDRESS);
      expect([refused.statusCode, refused.json()]).toEqual([500, { error: "internal" }]);
    });

    expect(printed).toEqual([["console.error", "Request refused, its limit can't be counted: error"]]);
  });

  it("answers a signed-in Member, and keeps the Love languages they choose", async () => {
    const { db, url } = await databases.createMigrated();
    await storeHouseholds(db, [alexAndSamLinked]);
    await makePostgresSessionsRepository(db).save("alexs-session-token", alexIdentity);
    const { server } = await startOn(url);
    const { server: secondCopy } = await startOn(url);
    const headers = { authorization: "Bearer alexs-session-token" };
    const loveLanguages: LoveLanguages = ["quality-time", "acts-of-service"];
    const loveLanguagesOfEachMember = async () => {
      const shown = await secondCopy.inject({ method: "GET", url: "/household", headers });
      expect(shown.statusCode).toBe(200);
      return HouseholdView.parse(shown.json()).members.map((member) => member.loveLanguages);
    };
    expect(await loveLanguagesOfEachMember()).toEqual([[], []]);

    const set = await server.inject({
      method: "PUT",
      url: `/household/members/${alexId}/love-languages`,
      headers,
      payload: { loveLanguages },
    });

    expect(set.statusCode).toBe(200);
    expect(await loveLanguagesOfEachMember()).toEqual([loveLanguages, []]);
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

    expect(inviteRoutes).toEqual(expect.arrayContaining(CURRENT_INVITE_ROUTES));
    expect(await answerTo("GET /household")).toBe("GET /household 401");
    expect(await Promise.all(inviteRoutes.map(answerTo))).toEqual(inviteRoutes.map((route) => `${route} 404`));
  });

  it("serves exactly the routes listed in this file, each added on purpose", async () => {
    const { url } = await databases.createMigrated();
    const { server, routes } = await startOn(url);
    await server.ready();

    expect(
      withoutAutomaticHeadRoutes(routes).toSorted(),
      "The routes served on Postgres are listed on purpose, and an invite route needs the owner's go-ahead before it joins the list",
    ).toEqual(EVERY_ROUTE_SERVED_EACH_ADDED_ON_PURPOSE.toSorted());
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
