import {
  createHttpHeaders,
  type HttpClient,
  type PipelineRequest,
  type PipelineResponse,
} from "@azure/core-rest-pipeline";
import { setRecurrence } from "@kin/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAzureCalendarInviteSender } from "./azure-calendar-invite-sender";
import type { CalendarInvite } from "./core";

const endpoint = "https://kin-test.communication.azure.com";
const connectionString = `endpoint=${endpoint}/;accesskey=${Buffer.from("not-a-real-key").toString("base64")}`;
const senderAddress = "DoNotReply@0f1e2d3c-4b5a-4968-8776-655443322110.azurecomm.net";
const now = new Date("2026-11-20T17:00:00Z");

const invite: CalendarInvite = {
  method: "request",
  uid: "meeting-schedule-3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f@kin",
  sequence: 0,
  recurrence: setRecurrence({
    existing: undefined,
    setting: {
      cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
      time: "19:00",
      timeZone: "America/New_York",
    },
    now,
  }),
  to: [
    { address: "alex@example.com", name: "Alex" },
    { address: "sam@example.com", name: "Sam" },
  ],
  language: "en",
  sentAt: now,
};

type Reply = { readonly status: number; readonly body?: object; readonly headers?: Record<string, string> };

// Azure Communication Services' email API, as far as sending one email goes:
// the send is accepted and then polled until it settles. It answers each
// request with the next reply it was given, and keeps what it was sent, so a
// test runs the real SDK without a network.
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

// The adapter logs why a send failed; the tests read nothing from it.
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
    const message = send?.body as {
      senderAddress: string;
      content: { subject: string; plainText: string };
      recipients: { to: unknown[] };
      attachments: { name: string; contentType: string; contentInBase64: string }[];
      userEngagementTrackingDisabled: boolean;
    };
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
    // Folded lines joined back up.
    const ics = Buffer.from(attachment?.contentInBase64 ?? "", "base64").toString("utf8").replace(/\r\n /g, "");
    expect(ics).toContain("METHOD:REQUEST\r\n");
    expect(ics).toContain(`ORGANIZER;CN=Kin:mailto:${senderAddress}\r\n`);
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
