import {
  HouseholdExport,
  HouseholdView,
  MeetingScheduleSaved,
  MeetingScheduleView,
  MeetingView,
  err,
  ok,
  SignInResponse,
  TopicInbox,
  TopicView,
  type Result,
} from "@kin/shared";
import type { z } from "zod";
import type { KinApi } from "./ports";

type ErrorsByStatus<E extends string> = Readonly<Record<number, E | readonly E[]>>;

const knownErrorIn = async <E extends string>(
  response: Response,
  errors: E | readonly E[] | undefined,
): Promise<E | undefined> => {
  if (errors === undefined || typeof errors === "string") return errors;
  try {
    const body: unknown = await response.json();
    const named = typeof body === "object" && body !== null && "error" in body ? body.error : undefined;
    return errors.find((error) => error === named);
  } catch {
    return undefined;
  }
};

// Sends a request. Any network failure becomes "unreachable"; a known error
// status becomes its error, and any other failure status "unreachable".
const send = async <E extends string>(
  url: string,
  init: RequestInit,
  errorsByStatus: ErrorsByStatus<E>,
): Promise<Result<Response, E | "unreachable">> => {
  try {
    const response = await fetch(url, init);
    if (response.ok) return ok(response);
    const knownError = await knownErrorIn(response, errorsByStatus[response.status]);
    return err(knownError ?? "unreachable");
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
  errorsByStatus: ErrorsByStatus<E>,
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

// Sends a request to a route that names its failures in the body
// ({ "error": "no-meeting-schedule" }), several of them per status. A body
// error it doesn't know, like any other failure, becomes "unreachable".
const requestNamingErrors = async <T, E extends string>(
  url: string,
  init: RequestInit,
  schema: z.ZodType<T>,
  known: readonly E[],
): Promise<Result<T, E | "signed-out" | "unreachable">> => {
  try {
    const response = await fetch(url, init);
    if (response.status === 401) return err("signed-out");
    const body: unknown = await response.json();
    if (response.ok) {
      const parsed = schema.safeParse(body);
      return parsed.success ? ok(parsed.data) : err("unreachable");
    }
    const error = typeof body === "object" && body !== null && "error" in body ? body.error : undefined;
    const knownError = known.find((candidate) => candidate === error);
    return knownError ? err(knownError) : err("unreachable");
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

  listTopics: (sessionToken) =>
    request(`${baseUrl}/topics`, withSession(sessionToken), TopicInbox, {
      401: "signed-out",
      404: "household-not-set-up",
    }),

  addTopic: (sessionToken, topic) =>
    request(`${baseUrl}/topics`, withJsonBody("POST", topic, sessionToken), TopicView, {
      401: "signed-out",
      404: "household-not-set-up",
      409: "topic-inbox-full",
    }),

  updateTopic: (sessionToken, id, changes) =>
    request(
      `${baseUrl}/topics/${encodeURIComponent(id)}`,
      withJsonBody("PATCH", changes, sessionToken),
      TopicView,
      {
        401: "signed-out",
        404: ["household-not-set-up", "topic-not-found"],
      },
    ),

  // 204 with no body, so no content-type either.
  removeTopic: async (sessionToken, id) => {
    const sent = await send(
      `${baseUrl}/topics/${encodeURIComponent(id)}`,
      { ...withSession(sessionToken), method: "DELETE" },
      { 401: "signed-out", 404: ["household-not-set-up", "topic-not-found"] },
    );
    return sent.ok ? ok(undefined) : sent;
  },

  reorderTopics: (sessionToken, order) =>
    request(`${baseUrl}/topics/order`, withJsonBody("PUT", { order }, sessionToken), TopicInbox, {
      401: "signed-out",
      404: "household-not-set-up",
      409: "order-out-of-date",
    }),

  getMeetingSchedule: (sessionToken) =>
    requestNamingErrors(`${baseUrl}/meeting-schedule`, withSession(sessionToken), MeetingScheduleView, [
      "household-not-set-up",
      "no-meeting-schedule",
    ]),

  setMeetingSchedule: (sessionToken, setting) =>
    requestNamingErrors(
      `${baseUrl}/meeting-schedule`,
      withJsonBody("PUT", setting, sessionToken),
      MeetingScheduleSaved,
      ["household-not-set-up"],
    ),

  changeOccurrence: (sessionToken, occurrence, change) =>
    requestNamingErrors(
      `${baseUrl}/meeting-schedule/occurrences/${encodeURIComponent(occurrence)}`,
      withJsonBody("PUT", change, sessionToken),
      MeetingScheduleSaved,
      [
        "household-not-set-up",
        "no-meeting-schedule",
        "not-an-occurrence",
        "occurrence-over",
        "move-to-past",
        "too-many-changes",
      ],
    ),

  // No body, so no content-type: the API refuses an empty JSON body.
  startMeeting: (sessionToken) =>
    requestNamingErrors(
      `${baseUrl}/meetings`,
      { ...withSession(sessionToken), method: "POST" },
      MeetingView,
      ["household-not-set-up"],
    ),
});
