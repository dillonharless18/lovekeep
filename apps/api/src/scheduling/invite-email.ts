import { fillTemplate, formatDateTime, translations } from "@lovekeep/shared";
import type { CalendarInvite } from "./core";

export type InviteEmail = {
  readonly subject: string;
  readonly plainText: string;
};

export const inviteEmail = (invite: CalendarInvite): InviteEmail => {
  const strings = translations[invite.language].calendarInvite;
  if (invite.method === "cancel") {
    return { subject: strings.cancelSubject, plainText: strings.cancelBody };
  }
  if (!invite.next) {
    return { subject: strings.requestSubject, plainText: strings.requestBodyNoNext };
  }
  const next = formatDateTime(new Date(invite.next.startsAt), {
    language: invite.language,
    timeZone: invite.timeZone,
  });
  return { subject: strings.requestSubject, plainText: fillTemplate(strings.requestBody, { next }) };
};
