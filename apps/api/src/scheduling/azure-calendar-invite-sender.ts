import { EmailClient, KnownEmailSendStatus, type EmailMessage } from "@azure/communication-email";
import { isRestError, type HttpClient } from "@azure/core-rest-pipeline";
import { err, ok } from "@kin/shared";
import type { CalendarInvite } from "./core";
import { toICalendar } from "./icalendar";
import { inviteEmail } from "./invite-email";
import type { CalendarInviteSender } from "./ports";

const SEND_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 1_000;

export type AzureCalendarInviteSenderConfig = {
  readonly connectionString: string;
  readonly senderAddress: string;
  readonly httpClient?: HttpClient;
  readonly timeoutMs?: number;
  readonly pollIntervalMs?: number;
};

const toMessage = (invite: CalendarInvite, senderAddress: string): EmailMessage => {
  const { subject, plainText } = inviteEmail(invite);
  const ics = toICalendar(invite, { organizer: senderAddress });
  return {
    senderAddress,
    content: { subject, plainText },
    recipients: { to: invite.to.map(({ address, name }) => ({ address, displayName: name })) },
    attachments: [
      { name: "kin-meetings.ics", contentType: "text/calendar", contentInBase64: Buffer.from(ics).toString("base64") },
    ],
    disableUserEngagementTracking: true,
  };
};

const isTimeout = (error: unknown) =>
  error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");

// @azure/core-lro reports an operation Azure failed as a plain Error whose
// message starts this way, followed by the service's code and message.
const isFailedOperation = (error: unknown) =>
  error instanceof Error && error.message.startsWith("The long-running operation has failed");

const notSent = (code: string | undefined) => {
  console.error(`Calendar invite not sent: ${code ?? "unknown"}`);
  return err("not-sent" as const);
};

export const makeAzureCalendarInviteSender = (config: AzureCalendarInviteSenderConfig): CalendarInviteSender => {
  const client = new EmailClient(config.connectionString, {
    ...(config.httpClient ? { httpClient: config.httpClient } : {}),
  });
  const timeoutMs = config.timeoutMs ?? SEND_TIMEOUT_MS;
  const pollIntervalMs = config.pollIntervalMs ?? POLL_INTERVAL_MS;

  return {
    send: async (invite) => {
      const abortSignal = AbortSignal.timeout(timeoutMs);
      try {
        const poller = await client.beginSend(toMessage(invite, config.senderAddress), {
          abortSignal,
          updateIntervalInMs: pollIntervalMs,
        });
        const result = await poller.pollUntilDone({ abortSignal });
        return result.status === KnownEmailSendStatus.Succeeded ? ok(undefined) : notSent(result.error?.code);
      } catch (error) {
        if (isRestError(error)) return notSent(error.code ?? String(error.statusCode ?? ""));
        if (isTimeout(error) || abortSignal.aborted) return notSent("timeout");
        if (isFailedOperation(error)) return notSent("operation-failed");
        throw error;
      }
    },
  };
};
