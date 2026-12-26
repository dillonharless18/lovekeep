import { EmailClient, KnownEmailSendStatus, type EmailMessage } from "@azure/communication-email";
import { isRestError, type HttpClient } from "@azure/core-rest-pipeline";
import { err, ok } from "@lovekeep/shared";
import type { CalendarInvite, InviteRecipient } from "./core";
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

const toMessage = (invite: CalendarInvite, recipient: InviteRecipient, senderAddress: string): EmailMessage => {
  const own = { ...invite, to: [recipient] };
  const { subject, plainText } = inviteEmail(own);
  const ics = toICalendar(own, { organizer: senderAddress });
  return {
    senderAddress,
    content: { subject, plainText },
    recipients: { to: [{ address: recipient.address }] },
    attachments: [
      { name: "lovekeep-meetings.ics", contentType: "text/calendar", contentInBase64: Buffer.from(ics).toString("base64") },
    ],
    disableUserEngagementTracking: true,
  };
};

const isTimeout = (error: unknown) =>
  error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");

const CORE_LRO_FAILED_OPERATION_PREFIX = "The long-running operation has failed";

const isFailedOperation = (error: unknown) =>
  error instanceof Error && error.message.startsWith(CORE_LRO_FAILED_OPERATION_PREFIX);

const notSentCodeOf = (error: unknown, aborted: boolean): string | undefined => {
  if (isRestError(error)) return error.code ?? String(error.statusCode ?? "");
  if (isTimeout(error) || aborted) return "timeout";
  if (isFailedOperation(error)) return "operation-failed";
  return undefined;
};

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
      const sendTo = async (recipient: InviteRecipient) => {
        const poller = await client.beginSend(toMessage(invite, recipient, config.senderAddress), {
          abortSignal,
          updateIntervalInMs: pollIntervalMs,
        });
        return poller.pollUntilDone({ abortSignal });
      };
      try {
        const results = await Promise.all(invite.to.map(sendTo));
        const failed = results.find(({ status }) => status !== KnownEmailSendStatus.Succeeded);
        return failed ? notSent(failed.error?.code) : ok(undefined);
      } catch (error) {
        const code = notSentCodeOf(error, abortSignal.aborted);
        if (code === undefined) throw error;
        return notSent(code);
      }
    },
  };
};
