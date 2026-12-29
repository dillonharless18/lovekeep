import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { DEV_IDENTITY_TOKENS, EXPORTS_PER_MINUTE, SignInResponse } from "@lovekeep/shared";
import type { InjectOptions } from "fastify";
import { sql, type Kysely } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { composeWithFakes } from "../composition/fakes";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { makePostgresRequestCounter } from "../request-limits/postgres-request-counter";
import { makeRequestLimits } from "../request-limits/shell";
import { statementsWaitingForALock } from "../testing/postgres-locks";
import { buildServer, REQUESTS_PER_MINUTE, SIGN_IN_ATTEMPTS_PER_MINUTE } from "./server";

const MINUTE_MS = 60_000;
const now = new Date("2026-11-01T09:30:00.000Z");
const secret = "a-request-counter-secret-for-tests-only";

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;
let stopAll: (() => Promise<void>)[] = [];

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  db = connectDatabase(container.getConnectionUri());
  await migrateToLatest(db);
});

beforeEach(async () => {
  await db.deleteFrom("request_windows").execute();
});

afterEach(async () => {
  await Promise.all(stopAll.map((stop) => stop()));
  stopAll = [];
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

const openTwoConnections = (connections: Kysely<Database>) =>
  Promise.all([sql`select 1`.execute(connections), sql`select 1`.execute(connections)]);

const makeInstances = () => {
  const everythingElse = composeWithFakes({ audioSlotOrigin: () => "http://192.0.2.10:3000" });
  const clock = makeFakeClock(now);
  const start = (databaseUrl = container.getConnectionUri()) => {
    const ownConnections = connectDatabase(databaseUrl);
    const requestCounter = makePostgresRequestCounter(ownConnections, secret);
    const server = buildServer({ ...everythingElse, requestLimits: makeRequestLimits({ requestCounter, clock }) });
    let stopping: Promise<void> | undefined;
    const stop = () => (stopping ??= server.close().then(() => ownConnections.destroy()));
    stopAll.push(stop);
    return { server, stop, warmUp: () => openTwoConnections(ownConnections) };
  };
  return { clock, start };
};

type Instance = ReturnType<ReturnType<typeof makeInstances>["start"]>;

const signIn = async ({ server }: Instance) => {
  const signedIn = await server.inject({
    method: "POST",
    url: "/sessions",
    remoteAddress: "198.51.100.99",
    payload: { provider: "apple", identityToken: DEV_IDENTITY_TOKENS.apple },
  });
  return { authorization: `Bearer ${SignInResponse.parse(signedIn.json()).sessionToken}` };
};

const aSignInTry: InjectOptions = { method: "POST", url: "/sessions", payload: { provider: "apple", identityToken: "forged" } };
const anInvalidSession: InjectOptions = { method: "GET", url: "/household", headers: { authorization: "Bearer made-up" } };
const anExport: InjectOptions = { method: "GET", url: "/household/export" };

describe("request limits of two API instances on one database", () => {
  it.each([
    { name: "sign-in", allowed: SIGN_IN_ATTEMPTS_PER_MINUTE, request: aSignInTry, whenAllowed: 401 },
    { name: "signed-in route", allowed: REQUESTS_PER_MINUTE, request: anInvalidSession, whenAllowed: 401 },
    { name: "export", allowed: EXPORTS_PER_MINUTE, request: anExport, whenAllowed: 404 },
  ])("share one $name budget, which outlives a restart and ends when its window does", async ({ allowed, request, whenAllowed }) => {
    const { clock, start } = makeInstances();
    const first = start();
    const second = start();
    const headers = { ...(await signIn(first)), ...request.headers };
    const statusFrom = async ({ server }: Instance) => (await server.inject({ ...request, headers })).statusCode;

    for (let i = 0; i < allowed; i++) expect(await statusFrom(i % 2 === 0 ? first : second)).toBe(whenAllowed);
    expect([await statusFrom(first), await statusFrom(second)]).toEqual([429, 429]);

    await second.stop();
    const restarted = start();
    clock.set(new Date(now.getTime() + MINUTE_MS - 1));
    expect(await statusFrom(restarted)).toBe(429);

    clock.set(new Date(now.getTime() + MINUTE_MS));
    expect([await statusFrom(restarted), await statusFrom(first)]).toEqual([whenAllowed, whenAllowed]);
  });

  it("let exactly one of many exports made at once through when one is left", async () => {
    const { start } = makeInstances();
    const instances = [start(), start()] as const;
    const headers = await signIn(instances[0]);
    const exportFrom = ({ server }: Instance, remoteAddress: string) => server.inject({ ...anExport, headers, remoteAddress });
    for (let i = 0; i < EXPORTS_PER_MINUTE - 1; i++) await exportFrom(instances[0], "198.51.100.1");

    const atOnce = 4;
    await Promise.all([openTwoConnections(db), ...instances.map(({ warmUp }) => warmUp())]);
    const { underWay } = await db.transaction().execute(async (trx) => {
      await trx.selectFrom("request_windows").selectAll().forUpdate().execute();
      const sent = Array.from({ length: atOnce }, (_, i) => exportFrom(instances[i % 2 === 0 ? 0 : 1], `203.0.113.${i}`));
      await expect.poll(() => statementsWaitingForALock(db), { timeout: 5_000 }).toBe(atOnce);
      return { underWay: sent };
    });
    const answers = await Promise.all(underWay);

    const refused = answers.filter(({ statusCode }) => statusCode === 429);
    expect(refused).toHaveLength(atOnce - 1);
    expect(new Set(refused.map((answer) => answer.headers["retry-after"]))).toEqual(new Set(["60"]));
  });

  it("leave health checks out: many from one address are all answered and none is counted", async () => {
    const instance = makeInstances().start();

    const statuses = new Set<number>();
    for (let i = 0; i < REQUESTS_PER_MINUTE * 2; i++) {
      statuses.add((await instance.server.inject({ method: "GET", url: "/health" })).statusCode);
    }

    expect([...statuses]).toEqual([200]);
    expect(await db.selectFrom("request_windows").selectAll().execute()).toEqual([]);
  });

  it("refuse a request while the database can't be reached, logging only the error's name", async () => {
    // A spy, because the log line is the only report of the failure and no state holds it.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const nothingListensHere = "postgres://lovekeep:lovekeep@127.0.0.1:1/lovekeep";

    const refused = await makeInstances().start(nothingListensHere).server.inject(aSignInTry);

    expect([refused.statusCode, refused.json()]).toEqual([500, { error: "internal" }]);
    expect(logged.mock.calls).toEqual([["Request refused, its limit can't be counted: Error"]]);
    logged.mockRestore();
  });
});
