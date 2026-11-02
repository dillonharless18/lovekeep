import { HouseholdView, SignInResponse } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeHouseholds } from "../households/shell";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeIdentityVerifier } from "../sessions/fake-identity-verifier";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeFakeTokenGenerator } from "../sessions/fake-token-generator";
import { makeSessions } from "../sessions/shell";
import { buildServer, REQUESTS_PER_MINUTE, SIGN_IN_ATTEMPTS_PER_MINUTE } from "./server";

const alexAndSam = {
  yourName: "Alex",
  partnerName: "Sam",
  partnerEmail: "sam@example.com",
  language: "en",
};

const makeTestServer = (
  options: {
    readonly sessionsRepository?: ReturnType<typeof makeFakeSessionsRepository>;
    readonly trustedProxies?: readonly string[];
  } = {},
) => {
  const identityVerifier = makeFakeIdentityVerifier();
  identityVerifier.register("alex-apple-token", { provider: "apple", subject: "apple-alex" });
  identityVerifier.register("jordan-apple-token", { provider: "apple", subject: "apple-jordan" });

  const server = buildServer({
    sessions: makeSessions({
      identityVerifier,
      tokenGenerator: makeFakeTokenGenerator(),
      sessionsRepository: options.sessionsRepository ?? makeFakeSessionsRepository(),
    }),
    households: makeHouseholds({
      householdsRepository: makeFakeHouseholdsRepository(),
      idGenerator: makeFakeIdGenerator(),
    }),
  }, options.trustedProxies === undefined ? {} : { trustedProxies: options.trustedProxies });

  const signIn = async (identityToken: string) => {
    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider: "apple", identityToken },
    });
    return { authorization: `Bearer ${SignInResponse.parse(response.json()).sessionToken}` };
  };

  return { server, signIn };
};

describe("POST /sessions", () => {
  it("issues a session token for a verified identity token", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider: "apple", identityToken: "alex-apple-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(SignInResponse.safeParse(response.json()).success).toBe(true);
  });

  it("returns 401 for an identity token Apple didn't sign", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider: "apple", identityToken: "forged" },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: "invalid-identity-token" });
  });

  it("limits how often one caller can try to sign in", async () => {
    const { server } = makeTestServer();
    const attempt = () =>
      server.inject({
        method: "POST",
        url: "/sessions",
        payload: { provider: "apple", identityToken: "forged" },
      });

    for (let i = 0; i < SIGN_IN_ATTEMPTS_PER_MINUTE; i++) {
      expect((await attempt()).statusCode).toBe(401);
    }
    const limited = await attempt();

    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({ error: "rate-limited" });
  });

  describe("behind a trusted proxy", () => {
    const attempt = (server: ReturnType<typeof makeTestServer>["server"], from: string, forwardedFor: string) =>
      server.inject({
        method: "POST",
        url: "/sessions",
        remoteAddress: from,
        headers: { "x-forwarded-for": forwardedFor },
        payload: { provider: "apple", identityToken: "forged" },
      });

    it("limits each caller the proxy forwards separately", async () => {
      const { server } = makeTestServer({ trustedProxies: ["10.0.0.0/8"] });

      for (let i = 0; i < SIGN_IN_ATTEMPTS_PER_MINUTE; i++) {
        await attempt(server, "10.0.0.7", "203.0.113.1");
      }

      expect((await attempt(server, "10.0.0.7", "203.0.113.1")).statusCode).toBe(429);
      expect((await attempt(server, "10.0.0.7", "203.0.113.2")).statusCode).toBe(401);
    });

    it("ignores X-Forwarded-For from a caller that isn't the proxy", async () => {
      const { server } = makeTestServer({ trustedProxies: ["10.0.0.0/8"] });

      for (let i = 0; i < SIGN_IN_ATTEMPTS_PER_MINUTE; i++) {
        await attempt(server, "198.51.100.9", `203.0.113.${i}`);
      }

      expect((await attempt(server, "198.51.100.9", "203.0.113.99")).statusCode).toBe(429);
    });
  });

  it("returns 400 for a malformed request", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider: "myspace", identityToken: "" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("unexpected failures", () => {
  it("answer 500 with a generic error, revealing nothing about the cause", async () => {
    const sessionsRepository = makeFakeSessionsRepository();
    sessionsRepository.simulateOutage(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
    const { server } = makeTestServer({ sessionsRepository });

    const response = await server.inject({
      method: "GET",
      url: "/household",
      headers: { authorization: "Bearer session-token-1" },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: "internal" });
  });

  it("answer a body that isn't JSON with 400 invalid-request", async () => {
    const { server } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/sessions",
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });
});

describe("signed-in routes", () => {
  it("limit callers even when their session token is invalid", async () => {
    const { server } = makeTestServer();
    const attempt = () =>
      server.inject({ method: "GET", url: "/household", headers: { authorization: "Bearer made-up" } });

    for (let i = 0; i < REQUESTS_PER_MINUTE; i++) expect((await attempt()).statusCode).toBe(401);

    expect((await attempt()).statusCode).toBe(429);
  });

  it.each([
    ["no session token", {}],
    ["an unknown session token", { authorization: "Bearer made-up" }],
  ])("return 401 with %s", async (_, headers) => {
    const { server } = makeTestServer();

    const response = await server.inject({ method: "GET", url: "/household", headers });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: "not-signed-in" });
  });
});

describe("/household", () => {
  it("returns 404 household-not-set-up before setup", async () => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "GET",
      url: "/household",
      headers: await signIn("alex-apple-token"),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "household-not-set-up" });
  });

  it("sets up the Household, then returns it", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");

    const created = await server.inject({
      method: "POST",
      url: "/household",
      headers,
      payload: alexAndSam,
    });
    const loaded = await server.inject({ method: "GET", url: "/household", headers });

    expect(created.statusCode).toBe(201);
    expect(loaded.statusCode).toBe(200);
    const household = HouseholdView.parse(loaded.json());
    expect(household.members).toMatchObject([
      { name: "Alex", linked: true },
      { name: "Sam", email: "sam@example.com", linked: false },
    ]);
    expect(created.json()).toEqual(loaded.json());
  });

  it("returns 409 when the Household is already set up", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await server.inject({ method: "POST", url: "/household", headers, payload: alexAndSam });

    const response = await server.inject({
      method: "POST",
      url: "/household",
      headers,
      payload: alexAndSam,
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "household-already-set-up" });
  });

  it.each([
    ["a blank name", { ...alexAndSam, partnerName: "  " }],
    ["an invalid partner email", { ...alexAndSam, partnerEmail: "sam at example" }],
    ["an unsupported language", { ...alexAndSam, language: "xx" }],
  ])("returns 400 for setup with %s", async (_, payload) => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "POST",
      url: "/household",
      headers: await signIn("alex-apple-token"),
      payload,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-request" });
  });

  it("edits names and the partner email", async () => {
    const { server, signIn } = makeTestServer();
    const headers = await signIn("alex-apple-token");
    await server.inject({ method: "POST", url: "/household", headers, payload: alexAndSam });

    const response = await server.inject({
      method: "PATCH",
      url: "/household",
      headers,
      payload: { yourName: "Alexandra", partnerEmail: "samuel@example.com" },
    });

    expect(response.statusCode).toBe(200);
    expect(HouseholdView.parse(response.json()).members).toMatchObject([
      { name: "Alexandra" },
      { name: "Sam", email: "samuel@example.com" },
    ]);
  });

  it("only ever shows and edits the signed-in Member's own Household", async () => {
    const { server, signIn } = makeTestServer();
    const alex = await signIn("alex-apple-token");
    const jordan = await signIn("jordan-apple-token");
    await server.inject({ method: "POST", url: "/household", headers: alex, payload: alexAndSam });
    await server.inject({
      method: "POST",
      url: "/household",
      headers: jordan,
      payload: { yourName: "Jordan", partnerName: "Riley", language: "en" },
    });

    await server.inject({
      method: "PATCH",
      url: "/household",
      headers: jordan,
      payload: { partnerName: "Morgan", partnerEmail: "morgan@example.com" },
    });

    const alexSees = await server.inject({ method: "GET", url: "/household", headers: alex });
    const jordanSees = await server.inject({ method: "GET", url: "/household", headers: jordan });
    expect(HouseholdView.parse(alexSees.json()).members).toMatchObject([
      { name: "Alex", you: true },
      { name: "Sam", email: "sam@example.com", you: false },
    ]);
    expect(HouseholdView.parse(jordanSees.json()).members).toMatchObject([
      { name: "Jordan", you: true },
      { name: "Morgan", email: "morgan@example.com", you: false },
    ]);
  });

  it.each([
    ["the skeleton's open lookup by Couple id", "/couples/6f1c1e2a-8a43-4c1a-9d6e-0b7e8f6d2c11"],
    ["the Couple path from before the rename", "/couple"],
  ])("no longer serves %s", async (_, url) => {
    const { server, signIn } = makeTestServer();

    const response = await server.inject({
      method: "GET",
      url,
      headers: await signIn("alex-apple-token"),
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).not.toHaveProperty("members");
  });
});
