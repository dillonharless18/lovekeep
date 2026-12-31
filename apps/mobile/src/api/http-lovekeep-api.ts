import {
  type ActionItemOwnerChoice,
  ActionItemList,
  AgendaViewWithLaterSections,
  HouseholdExport,
  HOUSEHOLD_INVITE_REFUSAL_STATUSES,
  HOUSEHOLD_REFUSAL_STATUSES,
  HouseholdInviteView,
  HouseholdView,
  ImportantDateList,
  ImportantDateView,
  type JoinCodeToRedeem,
  JoinProgress,
  ListedActionItemView,
  type LoveLanguagesChoice,
  MeetingScheduleSaved,
  MeetingScheduleView,
  MeetingView,
  NewHouseholdInvite,
  PastMeetings,
  PHONE_ID_HEADER,
  SummaryView,
  Transcript,
  err,
  ok,
  SignInResponse,
  TopicInbox,
  TopicView,
  type UploadSlotRequest,
  UploadSlotView,
  WaitingToJoin,
  type Result,
} from "@lovekeep/shared";
import type { z } from "zod";
import type { ThisPhone } from "../phone/ports";
import type { LovekeepApi } from "./ports";

type ErrorsByStatus<E extends string> = Readonly<Record<number, E | readonly E[]>>;

const refusalsByStatus = <E extends string>(
  statuses: Readonly<Record<E, number>>,
  unreadByThePhone: readonly NoInfer<E>[] = [],
): Readonly<Record<number, readonly E[]>> => {
  const errorsThePhoneReads = (Object.keys(statuses) as E[]).filter((error) => !unreadByThePhone.includes(error));
  const statusesThePhoneReads = [...new Set(errorsThePhoneReads.map((error) => statuses[error]))];
  return Object.fromEntries(
    statusesThePhoneReads.map((status) => [status, errorsThePhoneReads.filter((error) => statuses[error] === status)]),
  );
};

const LOVEKEEP_NAMES_ITS_404 = [404];
const LOVEKEEP_NAMES_ITS_403_AND_404 = [403, 404];
const LOVEKEEP_NAMES_ITS_TOPIC_REFUSALS = [403, 404, 422];
const LOVEKEEP_NAMES_ITS_404_AND_429 = [404, 429];
const LOVEKEEP_NAMES_ITS_401_AND_404 = [401, 404];
const LOVEKEEP_NAMES_ITS_401_AND_422 = [401, 422];
const LOVEKEEP_NAMES_ITS_UPLOAD_REFUSALS = [401, 402, 403, 404, 422, 429];

const lovekeepNameFor = (error: string) => (error === "signed-out" ? "not-signed-in" : error);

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
  statusesLovekeepMustName: readonly number[],
): Promise<E | undefined> => {
  if (errors === undefined) return undefined;
  const candidates: readonly E[] = typeof errors === "string" ? [errors] : errors;
  const [onlyCandidate] = candidates;
  if (candidates.length === 1 && !statusesLovekeepMustName.includes(response.status)) return onlyCandidate;
  const named = await errorNamedIn(response);
  return candidates.find((error) => lovekeepNameFor(error) === named);
};

const send = async <E extends string>(
  url: string,
  init: RequestInit | Promise<RequestInit>,
  errorsByStatus: ErrorsByStatus<E>,
  statusesLovekeepMustName: readonly number[] = LOVEKEEP_NAMES_ITS_404,
): Promise<Result<Response, E | "unreachable">> => {
  try {
    const response = await fetch(url, await init);
    if (response.ok) return ok(response);
    const knownError = await knownErrorIn(response, errorsByStatus[response.status], statusesLovekeepMustName);
    return err(knownError ?? "unreachable");
  } catch {
    return err("unreachable");
  }
};

const request = async <T, E extends string>(
  url: string,
  init: RequestInit | Promise<RequestInit>,
  schema: z.ZodType<T>,
  errorsByStatus: ErrorsByStatus<E>,
  statusesLovekeepMustName: readonly number[] = LOVEKEEP_NAMES_ITS_404,
): Promise<Result<T, E | "unreachable">> => {
  const sent = await send(url, init, errorsByStatus, statusesLovekeepMustName);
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
  init: RequestInit | Promise<RequestInit>,
  errorsByStatus: ErrorsByStatus<E>,
  statusesLovekeepMustName: readonly number[] = LOVEKEEP_NAMES_ITS_404,
): Promise<Result<void, E | "unreachable">> => {
  const sent = await send(url, init, errorsByStatus, statusesLovekeepMustName);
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

const namesASlot = ({ recording, after }: UploadSlotRequest) => recording !== undefined || after !== undefined;

const withoutBody = (method: string, sessionToken: string): RequestInit => ({
  ...withSession(sessionToken),
  method,
});

const sentFrom = async (phoneIdOf: ThisPhone["id"], init: RequestInit): Promise<RequestInit> => {
  const phoneId = await phoneIdOf();
  return phoneId ? { ...init, headers: { ...init.headers, [PHONE_ID_HEADER]: phoneId } } : init;
};

export const makeHttpLovekeepApi = (baseUrl: string, phoneIdOf: ThisPhone["id"]): LovekeepApi => ({
  signIn: (signInRequest) =>
    request(`${baseUrl}/sessions`, withJsonBody("POST", signInRequest), SignInResponse, {
      401: "invalid-identity-token",
    }),

  getHousehold: (sessionToken) =>
    request(
      `${baseUrl}/household`,
      withSession(sessionToken),
      HouseholdView,
      { 401: "signed-out", 404: "household-not-set-up" },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  setUpHousehold: (sessionToken, setup) =>
    request(`${baseUrl}/household`, withJsonBody("POST", setup, sessionToken), HouseholdView, {
      401: "signed-out",
      409: "household-already-set-up",
    }),

  updateHousehold: (sessionToken, changes) =>
    request(`${baseUrl}/household`, withJsonBody("PATCH", changes, sessionToken), HouseholdView, {
      401: "signed-out",
      ...refusalsByStatus(HOUSEHOLD_REFUSAL_STATUSES.update, ["email-owned-by-member"]),
    }),

  setLoveLanguages: (sessionToken, memberId, loveLanguages) =>
    request(
      `${baseUrl}/household/members/${encodeURIComponent(memberId)}/love-languages`,
      withJsonBody("PUT", { loveLanguages } satisfies LoveLanguagesChoice, sessionToken),
      HouseholdView,
      {
        401: "signed-out",
        ...refusalsByStatus(HOUSEHOLD_REFUSAL_STATUSES.setLoveLanguages),
        429: "rate-limited",
      },
      LOVEKEEP_NAMES_ITS_403_AND_404,
    ),

  leaveHousehold: (sessionToken) =>
    sendExpectingNoContent(`${baseUrl}/household/leave`, withoutBody("POST", sessionToken), {
      401: "signed-out",
      ...refusalsByStatus(HOUSEHOLD_REFUSAL_STATUSES.leave),
    }),

  deleteHousehold: (sessionToken) =>
    sendExpectingNoContent(`${baseUrl}/household`, withoutBody("DELETE", sessionToken), {
      401: "signed-out",
      ...refusalsByStatus(HOUSEHOLD_REFUSAL_STATUSES.delete),
    }),

  exportHousehold: (sessionToken) =>
    request(`${baseUrl}/household/export`, withSession(sessionToken), HouseholdExport, {
      401: "signed-out",
      404: "household-not-set-up",
      429: "rate-limited",
    }),

  createHouseholdInvite: (sessionToken) =>
    request(`${baseUrl}/household/invite`, withoutBody("POST", sessionToken), NewHouseholdInvite, {
      401: "signed-out",
      ...refusalsByStatus(HOUSEHOLD_INVITE_REFUSAL_STATUSES.create),
      429: "rate-limited",
    }),

  getHouseholdInvite: (sessionToken) =>
    request(
      `${baseUrl}/household/invite`,
      withSession(sessionToken),
      HouseholdInviteView,
      { 401: "signed-out", ...refusalsByStatus(HOUSEHOLD_INVITE_REFUSAL_STATUSES.view) },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  cancelHouseholdInvite: (sessionToken) =>
    sendExpectingNoContent(`${baseUrl}/household/invite`, withoutBody("DELETE", sessionToken), {
      401: "signed-out",
      ...refusalsByStatus(HOUSEHOLD_INVITE_REFUSAL_STATUSES.cancel),
    }),

  confirmWaitingJoin: (sessionToken, id) =>
    sendExpectingNoContent(
      `${baseUrl}/household/invite/waiting-join/${encodeURIComponent(id)}/confirm`,
      withoutBody("POST", sessionToken),
      { 401: "signed-out", ...refusalsByStatus(HOUSEHOLD_INVITE_REFUSAL_STATUSES.confirm) },
    ),

  declineWaitingJoin: (sessionToken, id) =>
    sendExpectingNoContent(
      `${baseUrl}/household/invite/waiting-join/${encodeURIComponent(id)}/decline`,
      withoutBody("POST", sessionToken),
      { 401: "signed-out", ...refusalsByStatus(HOUSEHOLD_INVITE_REFUSAL_STATUSES.decline) },
    ),

  redeemJoinCode: (sessionToken, joinCode) =>
    request(
      `${baseUrl}/waiting-join`,
      withJsonBody("POST", { joinCode } satisfies JoinCodeToRedeem, sessionToken),
      WaitingToJoin,
      {
        401: "signed-out",
        ...refusalsByStatus(HOUSEHOLD_INVITE_REFUSAL_STATUSES.redeem),
        429: "rate-limited",
      },
      LOVEKEEP_NAMES_ITS_401_AND_422,
    ),

  getJoinProgress: (sessionToken) =>
    request(
      `${baseUrl}/waiting-join`,
      withSession(sessionToken),
      JoinProgress,
      { 401: "signed-out" },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  withdrawWaitingJoin: (sessionToken) =>
    sendExpectingNoContent(`${baseUrl}/waiting-join`, withoutBody("DELETE", sessionToken), {
      401: "signed-out",
      ...refusalsByStatus(HOUSEHOLD_INVITE_REFUSAL_STATUSES.withdraw),
      429: "rate-limited",
    }),

  listTopics: (sessionToken) =>
    request(
      `${baseUrl}/topics`,
      withSession(sessionToken),
      TopicInbox,
      { 401: "signed-out", 404: "household-not-set-up" },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  addTopic: (sessionToken, topic) =>
    request(
      `${baseUrl}/topics`,
      withJsonBody("POST", topic, sessionToken),
      TopicView,
      {
        401: "signed-out",
        403: "not-topic-author",
        404: "household-not-set-up",
        409: "topic-inbox-full",
        422: "member-not-in-household",
      },
      LOVEKEEP_NAMES_ITS_TOPIC_REFUSALS,
    ),

  updateTopic: (sessionToken, id, changes) =>
    request(
      `${baseUrl}/topics/${encodeURIComponent(id)}`,
      withJsonBody("PATCH", changes, sessionToken),
      TopicView,
      {
        401: "signed-out",
        403: "not-topic-author",
        404: ["household-not-set-up", "topic-not-found"],
      },
      LOVEKEEP_NAMES_ITS_TOPIC_REFUSALS,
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
      sentFrom(phoneIdOf, withoutBody("POST", sessionToken)),
      MeetingView,
      { 401: "signed-out", 404: "household-not-set-up", 409: ["on-partners-phone", "on-your-other-phone"], 429: "too-many-meetings-today" },
      LOVEKEEP_NAMES_ITS_404_AND_429,
    ),

  recordConsent: (sessionToken, meetingId) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/consent`,
      sentFrom(phoneIdOf, withoutBody("PUT", sessionToken)),
      MeetingView,
      {
        401: "signed-out",
        404: ["household-not-set-up", "meeting-not-found"],
        409: ["meeting-not-in-progress", "on-partners-phone", "on-your-other-phone"],
      },
    ),

  revealPrivateTopics: (sessionToken, meetingId) =>
    sendExpectingNoContent(`${baseUrl}/meetings/${encodeURIComponent(meetingId)}/reveal`, withoutBody("PUT", sessionToken), {
      401: "signed-out",
      404: ["household-not-set-up", "meeting-not-found"],
      409: "meeting-not-in-progress",
    }),

  getMeeting: (sessionToken, meetingId) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}`,
      sentFrom(phoneIdOf, withSession(sessionToken)),
      MeetingView,
      { 401: "signed-out", 404: ["household-not-set-up", "meeting-not-found"] },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  endMeeting: (sessionToken, meetingId, end) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/end`,
      sentFrom(phoneIdOf, end ? withJsonBody("POST", end, sessionToken) : withoutBody("POST", sessionToken)),
      MeetingView,
      {
        401: "signed-out",
        404: ["household-not-set-up", "meeting-not-found"],
        409: ["meeting-not-in-progress", "recording-under-way"],
      },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  discardRecording: (sessionToken, meetingId, slotNumber) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/discard-recording`,
      sentFrom(phoneIdOf, withJsonBody("POST", { slotNumber }, sessionToken)),
      MeetingView,
      {
        401: "signed-out",
        403: ["not-recording-member", "not-recording-phone"],
        404: ["household-not-set-up", "meeting-not-found"],
        409: ["consent-missing", "meeting-not-in-progress", "upload-slot-changed"],
      },
      LOVEKEEP_NAMES_ITS_UPLOAD_REFUSALS,
    ),

  retryProcessing: (sessionToken, meetingId) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/retry`,
      withoutBody("POST", sessionToken),
      MeetingView,
      {
        401: "signed-out",
        402: "no-entitlement",
        404: ["household-not-set-up", "meeting-not-found"],
        409: ["meeting-not-failed", "audio-gone", "too-many-attempts"],
      },
      LOVEKEEP_NAMES_ITS_UPLOAD_REFUSALS,
    ),

  listPastMeetings: (sessionToken, before) =>
    request(
      `${baseUrl}/meetings${before === undefined ? "" : `?before=${encodeURIComponent(before)}`}`,
      withSession(sessionToken),
      PastMeetings,
      {
        401: "signed-out",
        404: "household-not-set-up",
      },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  getSummary: (sessionToken, meetingId) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/summary`,
      withSession(sessionToken),
      SummaryView,
      { 401: "signed-out", 404: ["household-not-set-up", "meeting-not-found"], 409: "not-summarized" },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  getTranscript: (sessionToken, meetingId) =>
    request(`${baseUrl}/meetings/${encodeURIComponent(meetingId)}/transcript`, withSession(sessionToken), Transcript, {
      401: "signed-out",
      404: ["household-not-set-up", "meeting-not-found"],
      409: "not-summarized",
    }),

  requestUploadSlot: (sessionToken, meetingId, slotRequest) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/upload-slot`,
      sentFrom(
        phoneIdOf,
        slotRequest && namesASlot(slotRequest) ? withJsonBody("POST", slotRequest, sessionToken) : withoutBody("POST", sessionToken),
      ),
      UploadSlotView,
      {
        401: "signed-out",
        403: ["not-recording-member", "not-recording-phone"],
        404: ["household-not-set-up", "meeting-not-found"],
        402: "no-entitlement",
        409: ["consent-missing", "meeting-not-in-progress", "recording-discarded", "upload-slot-changed"],
        429: "too-many-meetings-today",
      },
      LOVEKEEP_NAMES_ITS_UPLOAD_REFUSALS,
    ),

  confirmUpload: (sessionToken, meetingId) =>
    request(
      `${baseUrl}/meetings/${encodeURIComponent(meetingId)}/upload`,
      sentFrom(phoneIdOf, withoutBody("PUT", sessionToken)),
      MeetingView,
      {
        401: "signed-out",
        402: "no-entitlement",
        403: ["not-recording-member", "not-recording-phone"],
        404: ["household-not-set-up", "meeting-not-found"],
        409: ["audio-not-uploaded", "consent-missing", "recording-discarded"],
        422: "audio-too-large",
      },
      LOVEKEEP_NAMES_ITS_UPLOAD_REFUSALS,
    ),

  getAgenda: (sessionToken) =>
    request(
      `${baseUrl}/agenda`,
      sentFrom(phoneIdOf, withSession(sessionToken)),
      AgendaViewWithLaterSections,
      { 401: "signed-out", 404: "household-not-set-up" },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  listActionItems: (sessionToken) =>
    request(
      `${baseUrl}/action-items`,
      withSession(sessionToken),
      ActionItemList,
      { 401: "signed-out", 404: "household-not-set-up" },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  addActionItem: (sessionToken, actionItem) =>
    request(`${baseUrl}/action-items`, withJsonBody("POST", actionItem, sessionToken), ListedActionItemView, {
      401: "signed-out",
      404: "household-not-set-up",
      409: "too-many-action-items-added-by-hand",
      422: "member-not-in-household",
    }),

  updateActionItem: (sessionToken, id, replacement) =>
    request(
      `${baseUrl}/action-items/${encodeURIComponent(id)}`,
      withJsonBody("PUT", replacement, sessionToken),
      ListedActionItemView,
      {
        401: "signed-out",
        404: ["household-not-set-up", "action-item-not-found"],
        409: "action-item-from-a-meeting",
        422: "member-not-in-household",
      },
    ),

  removeActionItem: (sessionToken, id) =>
    sendExpectingNoContent(
      `${baseUrl}/action-items/${encodeURIComponent(id)}`,
      withoutBody("DELETE", sessionToken),
      {
        401: "signed-out",
        404: ["household-not-set-up", "action-item-not-found"],
        409: "action-item-from-a-meeting",
      },
    ),

  chooseActionItemOwner: (sessionToken, id, owner) =>
    sendExpectingNoContent(
      `${baseUrl}/action-items/${encodeURIComponent(id)}/owner`,
      withJsonBody("PUT", { owner } satisfies ActionItemOwnerChoice, sessionToken),
      {
        401: "signed-out",
        404: ["household-not-set-up", "action-item-not-found"],
        409: "action-item-added-by-hand",
        422: "member-not-in-household",
      },
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),

  markActionItemDone: (sessionToken, id) =>
    sendExpectingNoContent(
      `${baseUrl}/action-items/${encodeURIComponent(id)}/done`,
      withoutBody("PUT", sessionToken),
      { 401: "signed-out", 404: ["household-not-set-up", "action-item-not-found"] },
    ),

  reopenActionItem: (sessionToken, id) =>
    sendExpectingNoContent(
      `${baseUrl}/action-items/${encodeURIComponent(id)}/done`,
      withoutBody("DELETE", sessionToken),
      { 401: "signed-out", 404: ["household-not-set-up", "action-item-not-found"] },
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
      LOVEKEEP_NAMES_ITS_401_AND_404,
    ),
});
