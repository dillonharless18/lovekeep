import { formatDateTime, translations } from "@kin/shared";
import type { CalendarInvite } from "./core";

export type InviteEmail = {
  readonly subject: string;
  readonly plainText: string;
};

const fill = (template: string, values: Readonly<Record<string, string>>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "");

// The email an invite goes out in, from the catalog, in the Household's
// language. The next Meeting is written for that language, on the
// Household's clock.
export const inviteEmail = (invite: CalendarInvite): InviteEmail => {
  const strings = translations[invite.language].calendarInvite;
  const names = new Intl.ListFormat(invite.language, { type: "conjunction" }).format(
    invite.to.map(({ name }) => name),
  );
  if (invite.method === "cancel") {
    return { subject: strings.cancelSubject, plainText: fill(strings.cancelBody, { names }) };
  }
  if (!invite.next) {
    return { subject: strings.requestSubject, plainText: fill(strings.requestBodyNoNext, { names }) };
  }
  const next = formatDateTime(new Date(invite.next.startsAt), {
    language: invite.language,
    timeZone: invite.recurrence.rule.timeZone,
  });
  return { subject: strings.requestSubject, plainText: fill(strings.requestBody, { names, next }) };
};
