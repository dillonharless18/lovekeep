import {
  createHttpHeaders,
  type HttpClient,
  type PipelineRequest,
  type PipelineResponse,
} from "@azure/core-rest-pipeline";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alexAndSam } from "../testing/households";
import { makeAzureCalendarInviteSender } from "./azure-calendar-invite-sender";
import { invitesFor, type CalendarInviteRequest } from "./core";
import { recurrenceOf } from "./recurrence-for-tests";

const endpoint = "https://kin-test.communication.azure.com";
const connectionString = `endpoint=${endpoint}/;accesskey=${Buffer.from("not-a-real-key").toString("base64")}`;
const senderAddress = "DoNotReply@0f1e2d3c-4b5a-4968-8776-655443322110.azurecomm.net";
const now = new Date("2026-11-20T17:00:00Z");

const invite: CalendarInviteRequest = {
  method: "request",
  uid: "meeting-schedule-3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f@kin",
  sequence: 0,
  recurrence: recurrenceOf(
    {
      cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
      time: "19:00",
      timeZone: "America/New_York",
    },
    now,
  ),
  timeZone: "America/New_York",
  to: [
    { address: "alex@example.com", name: "Alex" },
    { address: "sam@example.com", name: "Sam" },
  ],
  language: "en",
  sentAt: now,
};

type Reply = { readonly status: number; readonly body?: object; readonly headers?: Record<string, string> };

type SentMessage = {
  senderAddress: string;
  content: { subject: string; plainText: string };
  recipients: { to: unknown[] };
  attachments: { name: string; contentType: string; contentInBase64: string }[];
  userEngagementTrackingDisabled: boolean;
};

const calendarLines = (message: SentMessage) =>
  Buffer.from(message.attachments[0]!.contentInBase64, "base64").toString("utf8").replace(/\r\n /g, "").split("\r\n");

const makeStandInEmailService = (replies: (operation: string) => readonly Reply[]) => {
  const received: { method: string; url: string; body: unknown }[] = [];
  let next = 0;

  const httpClient: HttpClient = {
    sendRequest: async (request: PipelineRequest): Promise<PipelineResponse> => {
      const body = typeof request.body === "string" ? JSON.parse(request.body) : undefined;
      received.push({ method: request.method, url: request.url, body });
      const operation = request.headers.get("operation-id") ?? "operation-1";
      const reply = replies(operation)[next++] ?? { status: 500 };
      return {
        request,
        status: reply.status,
        headers: createHttpHeaders({ "content-type": "application/json", "retry-after": "0", ...reply.headers }),
        bodyAsText: JSON.stringify(reply.body ?? {}),
      };
    },
  };

  return { httpClient, received: () => received };
};

const accepted = (operation: string): Reply => ({
  status: 202,
  headers: { "operation-location": `${endpoint}/emails/operations/${operation}?api-version=2025-09-01` },
  body: { id: operation, status: "Running" },
});

const settled = (operation: string, status: string): Reply => ({
  status: 200,
  body: { id: operation, status, ...(status === "Failed" ? { error: { code: "InvalidRecipient", message: "No" } } : {}) },
});

const senderOver = (httpClient: HttpClient) =>
  makeAzureCalendarInviteSender({ connectionString, senderAddress, httpClient, pollIntervalMs: 1 });

// A spy only to keep the adapter's console log out of the test output.
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("Azure calendar invite sender", () => {
  it("sends one email to every recipient, with Kin's .ics invite attached", async () => {
    const service = makeStandInEmailService((operation) => [accepted(operation), settled(operation, "Succeeded")]);

    const sent = await senderOver(service.httpClient).send(invite);

    expect(sent).toEqual({ ok: true, value: undefined });
    const [send] = service.received();
    expect(send?.method).toBe("POST");
    expect(send?.url).toMatch(/^https:\/\/kin-test\.communication\.azure\.com\/emails:send\?/);
    const message = send?.body as SentMessage;
    expect(message.senderAddress).toBe(senderAddress);
    expect(message.recipients.to).toEqual([
      { address: "alex@example.com", displayName: "Alex" },
      { address: "sam@example.com", displayName: "Sam" },
    ]);
    expect(message.content.subject).toBe("Your Kin meetings");
    expect(message.userEngagementTrackingDisabled).toBe(true);
    const [attachment] = message.attachments;
    expect(attachment?.name).toBe("kin-meetings.ics");
    expect(attachment?.contentType).toBe("text/calendar");
    expect(calendarLines(message)).toContain("METHOD:REQUEST");
    expect(calendarLines(message)).toContain(`ORGANIZER;CN=Kin:mailto:${senderAddress}`);
  });

  it("sends a removed address the original event UID and none of the replacement schedule", async () => {
    const [alex, sam] = alexAndSam.members;
    const household = {
      ...alexAndSam,
      members: [{ ...alex, email: "alex@example.com" }, { ...sam, name: "Samuel", email: "corrected@example.com" }],
      timeZone: "Europe/London",
    } as const;
    const replacement = recurrenceOf(
      {
        cadence: { kind: "monthly", week: "first", weekday: "sunday" },
        time: "10:30",
        timeZone: household.timeZone,
      },
      now,
    );
    const plan = invitesFor({
      household,
      existing: {
        householdId: household.id,
        recurrence: invite.recurrence,
        invite: { holders: invite.to, sequence: invite.sequence, timeZone: invite.timeZone, upToDate: true },
      },
      recurrence: { ...replacement, changes: [{ kind: "skipped", occurrence: replacement.rule.firstOn }] },
      now,
    });
    if (!plan.request || !plan.cancel) throw new Error("Expected a request and cancellation");
    const service = makeStandInEmailService((operation) => [
      accepted(operation), settled(operation, "Succeeded"),
      accepted(operation), settled(operation, "Succeeded"),
    ]);
    const sender = senderOver(service.httpClient);

    expect((await sender.send(plan.request)).ok).toBe(true);
    expect((await sender.send(plan.cancel)).ok).toBe(true);

    const [request, cancellation] = service.received()
      .filter(({ method }) => method === "POST")
      .map(({ body }) => body as SentMessage);
    if (!request || !cancellation) throw new Error("Expected two email submissions");
    expect(request.recipients.to).toEqual([
      { address: "alex@example.com", displayName: "Alex" },
      { address: "corrected@example.com", displayName: "Samuel" },
    ]);
    expect(calendarLines(request)).toEqual(expect.arrayContaining([
      "METHOD:REQUEST",
      "RRULE:FREQ=MONTHLY;BYDAY=1SU",
      "DTSTART;TZID=Europe/London:20261206T103000",
      "EXDATE;TZID=Europe/London:20261206T103000",
    ]));
    expect(cancellation.recipients.to).toEqual([{ address: "sam@example.com", displayName: "Sam" }]);
    expect(cancellation.content).toEqual({
      subject: "Your Kin meetings are cancelled",
      plainText: "Hi Sam,\n\nYou won't get Kin meeting invites at this address any more. Open the attached invite to take the meetings off your calendar.",
    });
    expect(calendarLines(cancellation)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Kin//Meeting Schedule//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:CANCEL",
      "BEGIN:VEVENT",
      `UID:${invite.uid}`,
      "SEQUENCE:1",
      "DTSTAMP:20261120T170000Z",
      `ORGANIZER;CN=Kin:mailto:${senderAddress}`,
      "ATTENDEE;CN=Sam;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:sam@example.com",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("is not-sent when the email service fails the send", async () => {
    const service = makeStandInEmailService((operation) => [accepted(operation), settled(operation, "Failed")]);

    expect(await senderOver(service.httpClient).send(invite)).toEqual({ ok: false, error: "not-sent" });
  });

  it("is not-sent when the email service refuses the request", async () => {
    const service = makeStandInEmailService(() => [
      { status: 401, body: { error: { code: "Denied", message: "Denied." } } },
    ]);

    expect(await senderOver(service.httpClient).send(invite)).toEqual({ ok: false, error: "not-sent" });
  });

  // Reads the console spy: the log line is the behaviour, and no state shows it.
  it("logs only the service's error code, never its message or the addresses", async () => {
    const service = makeStandInEmailService(() => [
      { status: 400, body: { error: { code: "InvalidRecipient", message: "sam@example.com is invalid" } } },
    ]);

    await senderOver(service.httpClient).send(invite);

    const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(logged).toContain("InvalidRecipient");
    expect(logged).not.toContain("@example.com");
    expect(logged).not.toContain("is invalid");
  });

  it("gives up as not-sent when the email service doesn't settle in time", async () => {
    const service = makeStandInEmailService((operation) => [
      accepted(operation),
      ...Array.from({ length: 1000 }, () => ({ status: 200, body: { id: operation, status: "Running" } })),
    ]);
    const sender = makeAzureCalendarInviteSender({
      connectionString,
      senderAddress,
      httpClient: service.httpClient,
      pollIntervalMs: 1,
      timeoutMs: 50,
    });

    expect(await sender.send(invite)).toEqual({ ok: false, error: "not-sent" });
  });
});
