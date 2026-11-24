import { fillTemplate, formatDateTime, translations } from "@kin/shared";
import type { CalendarInvite } from "./core";

export type InviteEmail = {
  readonly subject: string;
  readonly plainText: string;
};

export const inviteEmail = (invite: CalendarInvite): InviteEmail => {
  const strings = translations[invite.language].calendarInvite;
  const names = new Intl.ListFormat(invite.language, { type: "conjunction" }).format(
    invite.to.map(({ name }) => name),
  );
  if (invite.method === "cancel") {
    return { subject: strings.cancelSubject, plainText: fillTemplate(strings.cancelBody, { names }) };
  }
  if (!invite.next) {
    return { subject: strings.requestSubject, plainText: fillTemplate(strings.requestBodyNoNext, { names }) };
  }
  const next = formatDateTime(new Date(invite.next.startsAt), {
    language: invite.language,
    timeZone: invite.timeZone,
  });
  return { subject: strings.requestSubject, plainText: fillTemplate(strings.requestBody, { names, next }) };
};
