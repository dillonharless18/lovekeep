import { EmailClient, KnownEmailSendStatus, type EmailMessage } from "@azure/communication-email";
import { isRestError, type HttpClient } from "@azure/core-rest-pipeline";
import { err, ok } from "@kin/shared";
import type { CalendarInvite } from "./core";
import { toICalendar } from "./icalendar";
import { inviteEmail } from "./invite-email";
import type { CalendarInviteSender } from "./ports";

// How long one invite may take, from the send to Azure settling it, before
// it counts as not sent. The request that changed the schedule waits on it.
const SEND_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 1_000;

export type AzureCalendarInviteSenderConfig = {
  // The Communication Services resource's connection string.
  readonly connectionString: string;
  // The MailFrom address of a domain connected to the resource. Azure's
  // managed test domain looks like DoNotReply@<guid>.azurecomm.net.
  readonly senderAddress: string;
  // For tests only: a stand-in for the network.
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
    // No tracking pixels or rewritten links in Kin's emails.
    disableUserEngagementTracking: true,
  };
};

const isTimeout = (error: unknown) =>
  error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");

// Sends the invite as one email to all its recipients through Azure
// Communication Services Email, with Kin's own .ics attached. Failures the
// service reports, or a send that doesn't settle in time, are "not-sent"; the
// log gets the reason but no addresses.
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
        if (result.status === KnownEmailSendStatus.Succeeded) return ok(undefined);
        console.error(`Calendar invite not sent: ${result.status} ${result.error?.code ?? ""}`);
        return err("not-sent");
      } catch (error) {
        if (isRestError(error)) {
          console.error(`Calendar invite not sent: ${error.statusCode ?? ""} ${error.code ?? ""}`);
          return err("not-sent");
        }
        if (isTimeout(error) || abortSignal.aborted) {
          console.error("Calendar invite not sent: timed out");
          return err("not-sent");
        }
        // The poller (@azure/core-lro) reports a send Azure failed as this
        // error, with the service's code and message after it.
        if (error instanceof Error && error.message.startsWith("The long-running operation has failed")) {
          console.error(`Calendar invite not sent: ${error.message}`);
          return err("not-sent");
        }
        throw error;
      }
    },
  };
};
