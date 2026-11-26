import {
  AgendaViewWithLaterSections,
  HouseholdExport,
  HouseholdView,
  ImportantDateList,
  ImportantDateView,
  MeetingScheduleSaved,
  MeetingScheduleView,
  MeetingView,
  err,
  ok,
  SignInResponse,
  TopicInbox,
  TopicView,
  UploadSlotView,
  type Result,
} from "@kin/shared";
import type { z } from "zod";
import type { KinApi } from "./ports";

type ErrorsByStatus<E extends string> = Readonly<Record<number, E | readonly E[]>>;

// A stopped Container App, a wrong base URL or a gateway mid-deploy also answers
// 404; reading theirs as Kin's would end the session on a Household that remains.
const KIN_NAMES_ITS_404 = [404];
// Signing out on a stranger's 401 would delete the recording the phone still holds.
const KIN_NAMES_ITS_UPLOAD_REFUSALS = [401, 403, 404, 422, 429];

const kinNameFor = (error: string) => (error === "signed-out" ? "not-signed-in" : error);

const errorNamedIn = async (response: Response): Promise<unknown> => {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && "error" in body ? body.error : undefined;
  } catch {
    return undefined;
  }
};

const knownErrorIn = async <E extends string>(
  response: Response,
  errors: E | readonly E[] | undefined,
  statusesKinMustName: readonly number[],
): Promise<E | undefined> => {
  if (errors === undefined) return undefined;
  const candidates: readonly E[] = typeof errors === "string" ? [errors] : errors;
  const [onlyCandidate] = candidates;
  if (candidates.length === 1 && !statusesKinMustName.includes(response.status)) return onlyCandidate;
  const named = await errorNamedIn(response);
  return candidates.find((error) => kinNameFor(error) === named);
};

const send = async <E extends string>(
  url: string,
  init: RequestInit,
  errorsByStatus: ErrorsByStatus<E>,
  statusesKinMustName: readonly number[] = KIN_NAMES_ITS_404,
): Promise<Result<Response, E | "unreachable">> => {
  try {
    const response = await fetch(url, init);
    if (response.ok) return ok(response);
    const knownError = await knownErrorIn(response, errorsByStatus[response.status], statusesKinMustName);
    return err(knownError ?? "unreachable");
  } catch {
    return err("unreachable");
  }
};

const request = async <T, E extends string>(
  url: string,
  init: RequestInit,
  schema: z.ZodType<T>,
  errorsByStatus: ErrorsByStatus<E>,
  statusesKinMustName: readonly number[] = KIN_NAMES_ITS_404,
): Promise<Result<T, E | "unreachable">> => {
  const sent = await send(url, init, errorsByStatus, statusesKinMustName);
  if (!sent.ok) return sent;
  try {
    const body = schema.safeParse(await sent.value.json());
    return body.success ? ok(body.data) : err("unreachable");
  } catch {
    return err("unreachable");
  }
};

const sendExpectingNoContent = async <E extends string>(
  url: string,
  init: RequestInit,
  errorsByStatus: ErrorsByStatus<E>,
  statusesKinMustName: readonly number[] = KIN_NAMES_ITS_404,
): Promise<Result<void, E | "unreachable">> => {
  const sent = await send(url, init, errorsByStatus, statusesKinMustName);
  if (!sent.ok) return sent;
  return sent.value.status === 204 ? ok(undefined) : err("unreachable");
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

// No content-type: the API refuses a JSON content-type with an empty body.
const withoutBody = (method: string, sessionToken: string): RequestInit => ({
  ...withSession(sessionToken),
  method,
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
    }),

  deleteHousehold: (sessionToken) =>
    sendExpectingNoContent(`${baseUrl}/household`, withoutBody("DELETE", sessionToken), {
      401: "signed-out",
      404: "household-not-set-up",
    }),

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

  removeTopic: (sessionToken, id) =>
    sendExpectingNoContent(
      `${baseUrl}/topics/${encodeURIComponent(id)}`,
      withoutBody("DELETE", sessionToken),
      { 401: "signed-out", 404: ["household-not-set-up", "topic-not-found"] },
    ),

  reorderTopics: (sessionToken, order) =>
    request(`${baseUrl}/topics/order`, withJsonBody("PUT", { order }, sessionToken), TopicInbox, {
      401: "signed-out",
      404: "household-not-set-up",
      409: "order-out-of-date",
    }),

  getMeetingSchedule: (sessionToken) =>
    request(`${baseUrl}/meeting-schedule`, withSession(sessionToken), MeetingScheduleView, {
      401: "signed-out",
      404: ["household-not-set-up", "no-meeting-schedule"],
    }),

  setMeetingSchedule: (sessionToken, setting) =>
    request(
      `${baseUrl}/meeting-schedule`,
      withJsonBody("PUT", setting, sessionToken),
      MeetingScheduleSaved,
      { 401: "signed-out", 404: "household-not-set-up", 422: "too-far-ahead" },
    ),

  changeOccurrence: (sessionToken, occurrence, change) =>
    request(
      `${baseUrl}/meeting-schedule/occurrences/${encodeURIComponent(occurrence)}`,
      withJsonBody("PUT", change, sessionToken),
      MeetingScheduleSaved,
      {
        401: "signed-out",
        404: ["household-not-set-up", "no-meeting-schedule"],
        422: ["not-an-occurrence", "occurrence-over", "move-to-past", "too-far-ahead", "too-many-changes"],
      },
    ),

  startMeeting: (sessionToken) =>
    request(
      `${baseUrl}/meetings`,
      withoutBody("POST", sessionToken),
      MeetingView,
      { 401: "signed-out", 404: "household-not-set-up", 429: "too-many-meetings-today" },
      // Every caller's 429 for too many requests would otherwise read as a sixth Meeting.
      [404, 429],
    ),

  recordConsent: (sessionToken, meetingId) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/consent`,
      withoutBody("PUT", sessionToken),
      MeetingView,
      { 401: "signed-out", 404: ["household-not-set-up", "meeting-not-found"], 409: "meeting-not-in-progress" },
    ),

  getMeeting: (sessionToken, meetingId) =>
    request(`${baseUrl}/meetings/${encodeURIComponent(meetingId)}`, withSession(sessionToken), MeetingView, {
      401: "signed-out",
      404: ["household-not-set-up", "meeting-not-found"],
    }),

  requestUploadSlot: (sessionToken, meetingId) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/upload-slot`,
      withoutBody("POST", sessionToken),
      UploadSlotView,
      {
        401: "signed-out",
        403: "not-recording-member",
        404: ["household-not-set-up", "meeting-not-found"],
        409: ["consent-missing", "meeting-not-in-progress"],
        429: "too-many-meetings-today",
      },
      KIN_NAMES_ITS_UPLOAD_REFUSALS,
    ),

  confirmUpload: (sessionToken, meetingId) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/upload`,
      withoutBody("PUT", sessionToken),
      MeetingView,
      {
        401: "signed-out",
        403: "not-recording-member",
        404: ["household-not-set-up", "meeting-not-found"],
        409: ["audio-not-uploaded", "consent-missing"],
        422: "audio-too-large",
      },
      KIN_NAMES_ITS_UPLOAD_REFUSALS,
    ),

  getAgenda: (sessionToken) =>
    request(
      `${baseUrl}/agenda`,
      withSession(sessionToken),
      AgendaViewWithLaterSections,
      { 401: "signed-out", 404: "household-not-set-up" },
      // The recorder loads the Agenda: signing out on a stranger's 401 would end the recording.
      [401, 404],
    ),
  listImportantDates: (sessionToken) =>
    request(`${baseUrl}/important-dates`, withSession(sessionToken), ImportantDateList, {
      401: "signed-out",
      404: "household-not-set-up",
    }),

  addImportantDate: (sessionToken, importantDate) =>
    request(
      `${baseUrl}/important-dates`,
      withJsonBody("POST", importantDate, sessionToken),
      ImportantDateView,
      { 401: "signed-out", 404: "household-not-set-up", 409: "too-many-important-dates" },
    ),

  updateImportantDate: (sessionToken, id, replacement) =>
    request(
      `${baseUrl}/important-dates/${encodeURIComponent(id)}`,
      withJsonBody("PUT", replacement, sessionToken),
      ImportantDateView,
      { 401: "signed-out", 404: ["household-not-set-up", "important-date-not-found"] },
    ),

  removeImportantDate: (sessionToken, id) =>
    sendExpectingNoContent(
      `${baseUrl}/important-dates/${encodeURIComponent(id)}`,
      withoutBody("DELETE", sessionToken),
      { 401: "signed-out", 404: ["household-not-set-up", "important-date-not-found"] },
    ),

  registerDeviceToken: (sessionToken, token) =>
    sendExpectingNoContent(`${baseUrl}/device-tokens`, withJsonBody("POST", { token }, sessionToken), {
      401: "signed-out",
      404: "household-not-set-up",
    }),

  unregisterDeviceToken: (sessionToken, token) =>
    sendExpectingNoContent(
      `${baseUrl}/device-tokens/unregister`,
      withJsonBody("POST", { token }, sessionToken),
      { 401: "signed-out", 404: "household-not-set-up", 429: "rate-limited" },
      // Signing out on a stranger's 401 would leave this phone getting the person's reminders.
      [401, 404],
    ),
});
