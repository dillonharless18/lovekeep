import {
  createHttpHeaders,
  type HttpClient,
  type PipelineRequest,
  type PipelineResponse,
} from "@azure/core-rest-pipeline";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAzureCalendarInviteSender } from "./azure-calendar-invite-sender";
import type { CalendarInvite } from "./core";
import { recurrenceOf } from "./recurrence-for-tests";

const endpoint = "https://lovekeep-test.communication.azure.com";
const connectionString = `endpoint=${endpoint}/;accesskey=${Buffer.from("not-a-real-key").toString("base64")}`;
const senderAddress = "DoNotReply@0f1e2d3c-4b5a-4968-8776-655443322110.azurecomm.net";
const now = new Date("2026-11-20T17:00:00Z");

const invite: CalendarInvite = {
  method: "request",
  uid: "meeting-schedule-3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f@lovekeep",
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

const makeStandInEmailService = (replies: (operation: string) => readonly Reply[]) => {
  const received: { method: string; url: string; body: unknown }[] = [];
  let sends = 0;
  let answered: ReadonlyMap<string, number> = new Map();

  const httpClient: HttpClient = {
    sendRequest: async (request: PipelineRequest): Promise<PipelineResponse> => {
      const body = typeof request.body === "string" ? JSON.parse(request.body) : undefined;
      received.push({ method: request.method, url: request.url, body });
      const polled = /\/emails\/operations\/([^?]+)/.exec(request.url)?.[1];
      sends += polled ? 0 : 1;
      const operation = polled ?? `operation-${sends}`;
      const index = answered.get(operation) ?? 0;
      answered = new Map([...answered, [operation, index + 1]]);
      const reply = replies(operation)[index] ?? { status: 500 };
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

const succeeding = (operation: string) => [accepted(operation), settled(operation, "Succeeded")];

type SentEmail = {
  readonly senderAddress: string;
  readonly content: { readonly subject: string; readonly plainText: string };
  readonly recipients: { readonly to: readonly unknown[] };
  readonly attachments: readonly { readonly name: string; readonly contentType: string; readonly contentInBase64: string }[];
  readonly userEngagementTrackingDisabled: boolean;
};

const sentEmails = (received: readonly { readonly method: string; readonly url: string; readonly body: unknown }[]) =>
  received.filter(({ method, url }) => method === "POST" && url.includes("/emails:send")).map(({ body }) => body as SentEmail);

const icsOf = (message: SentEmail) =>
  Buffer.from(message.attachments[0]?.contentInBase64 ?? "", "base64").toString("utf8").replace(/\r\n /g, "");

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
  it("sends each recipient their own email, with Lovekeep's .ics invite attached", async () => {
    const service = makeStandInEmailService(succeeding);

    const sent = await senderOver(service.httpClient).send(invite);

    expect(sent).toEqual({ ok: true, value: undefined });
    const sends = sentEmails(service.received());
    expect(sends.map(({ recipients }) => recipients.to)).toEqual([
      [{ address: "alex@example.com" }],
      [{ address: "sam@example.com" }],
    ]);
    const [send] = service.received();
    expect(send?.method).toBe("POST");
    expect(send?.url).toMatch(/^https:\/\/lovekeep-test\.communication\.azure\.com\/emails:send\?/);
    const [message] = sends;
    if (!message) throw new Error("No email was sent");
    expect(message.senderAddress).toBe(senderAddress);
    expect(message.content.subject).toBe("Your Lovekeep meetings");
    expect(message.userEngagementTrackingDisabled).toBe(true);
    const [attachment] = message.attachments;
    expect(attachment?.name).toBe("lovekeep-meetings.ics");
    expect(attachment?.contentType).toBe("text/calendar");
    const ics = icsOf(message);
    expect(ics).toContain("METHOD:REQUEST\r\n");
    expect(ics).toContain(`ORGANIZER;CN=Lovekeep:mailto:${senderAddress}\r\n`);
  });

  it("puts no Member's name, and no other recipient's address, in what each recipient gets", async () => {
    const service = makeStandInEmailService(succeeding);
    const named = {
      ...invite,
      to: [
        { address: "alex@example.com", name: "Read this at https://elsewhere.example now" },
        { address: "sam@example.com", name: "Sam Example" },
      ],
    };

    await senderOver(service.httpClient).send(named);

    const sends = sentEmails(service.received());
    expect(sends).toHaveLength(2);
    for (const [message, own, other] of [
      [sends[0], "alex@example.com", "sam@example.com"],
      [sends[1], "sam@example.com", "alex@example.com"],
    ] as const) {
      if (!message) throw new Error("No email was sent");
      const everything = [JSON.stringify(message.recipients), message.content.subject, message.content.plainText, icsOf(message)];
      for (const part of everything) {
        expect(part).not.toContain("elsewhere");
        expect(part).not.toContain("Sam Example");
        expect(part).not.toContain(other);
      }
      expect(icsOf(message).split("\r\n").filter((line) => line.startsWith("ATTENDEE"))).toEqual([
        `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${own}`,
      ]);
    }
  });

  it("sends to every recipient at once, and is not-sent when any one of them fails", async () => {
    const service = makeStandInEmailService((operation) => [
      accepted(operation),
      settled(operation, operation === "operation-2" ? "Failed" : "Succeeded"),
    ]);

    expect(await senderOver(service.httpClient).send(invite)).toEqual({ ok: false, error: "not-sent" });
    expect(sentEmails(service.received())).toHaveLength(2);
    expect(service.received().slice(0, 2).map(({ method }) => method)).toEqual(["POST", "POST"]);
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

  it.each([
    ["refuses the request with no error code, by its status", () => [{ status: 403, body: {} }], "403"],
    [
      "fails the send with no error code",
      (operation: string) => [accepted(operation), { status: 200, body: { id: operation, status: "Failed" } }],
      "operation-failed",
    ],
  ])("is not-sent when the email service %s, logging what it can name: the console spy is read since the log line is its only report", async (_, replies, logged) => {
    const service = makeStandInEmailService(replies);

    expect(await senderOver(service.httpClient).send(invite)).toEqual({ ok: false, error: "not-sent" });
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).toBe(`Calendar invite not sent: ${logged}`);
  });

  it("known bug 89: throws, rather than answering not-sent, when the email service cancels the send", async () => {
    const service = makeStandInEmailService((operation) => [
      accepted(operation),
      { status: 200, body: { id: operation, status: "Canceled" } },
    ]);

    await expect(senderOver(service.httpClient).send(invite)).rejects.toThrow("Operation was canceled");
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
