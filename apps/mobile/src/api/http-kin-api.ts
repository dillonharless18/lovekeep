import {
  HouseholdExport,
  HouseholdView,
  err,
  ok,
  SignInResponse,
  type Result,
} from "@kin/shared";
import type { z } from "zod";
import type { KinApi } from "./ports";

// Sends a request. Any network failure becomes "unreachable"; a known error
// status becomes its error, and any other failure status "unreachable".
const send = async <E extends string>(
  url: string,
  init: RequestInit,
  errorsByStatus: Readonly<Record<number, E>>,
): Promise<Result<Response, E | "unreachable">> => {
  try {
    const response = await fetch(url, init);
    const knownError = errorsByStatus[response.status];
    if (knownError) return err(knownError);
    return response.ok ? ok(response) : err("unreachable");
  } catch {
    return err("unreachable");
  }
};

// Sends a request and parses a successful body with the shared schema. A body
// that isn't JSON, or doesn't match, becomes "unreachable".
const request = async <T, E extends string>(
  url: string,
  init: RequestInit,
  schema: z.ZodType<T>,
  errorsByStatus: Readonly<Record<number, E>>,
): Promise<Result<T, E | "unreachable">> => {
  const sent = await send(url, init, errorsByStatus);
  if (!sent.ok) return sent;
  try {
    const body = schema.safeParse(await sent.value.json());
    return body.success ? ok(body.data) : err("unreachable");
  } catch {
    return err("unreachable");
  }
};

const withJsonBody = (method: string, body: unknown, sessionToken?: string): RequestInit => ({
  method,
  headers: {
    "content-type": "application/json",
    ...(sessionToken ? { authorization: `Bearer ${sessionToken}` } : {}),
  },
  body: JSON.stringify(body),
});

const withSession = (sessionToken: string): RequestInit => ({
  headers: { authorization: `Bearer ${sessionToken}` },
});

export const makeHttpKinApi = (baseUrl: string): KinApi => ({
  signIn: (signInRequest) =>
    request(`${baseUrl}/sessions`, withJsonBody("POST", signInRequest), SignInResponse, {
      401: "invalid-identity-token",
    }),

  getHousehold: (sessionToken) =>
    request(`${baseUrl}/household`, withSession(sessionToken), HouseholdView, {
      401: "signed-out",
      404: "household-not-set-up",
    }),

  setUpHousehold: (sessionToken, setup) =>
    request(`${baseUrl}/household`, withJsonBody("POST", setup, sessionToken), HouseholdView, {
      401: "signed-out",
      409: "household-already-set-up",
    }),

  updateHousehold: (sessionToken, changes) =>
    request(`${baseUrl}/household`, withJsonBody("PATCH", changes, sessionToken), HouseholdView, {
      401: "signed-out",
      404: "household-not-set-up",
      422: "member-not-in-household",
      // 403 email-owned-by-member needs a second linked Member, which arrives
      // with v2's partner invite, along with a shared-suite case for it.
    }),

  // 204 with no body. No content-type either: the API refuses an empty JSON body.
  deleteHousehold: async (sessionToken) => {
    const sent = await send(
      `${baseUrl}/household`,
      { ...withSession(sessionToken), method: "DELETE" },
      { 401: "signed-out", 404: "household-not-set-up" },
    );
    return sent.ok ? ok(undefined) : sent;
  },

  exportHousehold: (sessionToken) =>
    request(`${baseUrl}/household/export`, withSession(sessionToken), HouseholdExport, {
      401: "signed-out",
      404: "household-not-set-up",
      429: "rate-limited",
    }),
});
