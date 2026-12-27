import { err, ok, type MeetingRecurrence, type TimeZone } from "@lovekeep/shared";
import type { CalendarInvite } from "./core";
import type { CalendarInviteSender } from "./ports";

export type CalendarEntry = {
  readonly uid: string;
  readonly sequence: number;
  readonly recurrence: MeetingRecurrence;
  readonly timeZone: TimeZone;
};

type Trouble = "outage" | "stall" | { readonly breaks: Error } | undefined;

const calendarAfter = (
  calendar: ReadonlyMap<string, CalendarEntry>,
  invite: CalendarInvite,
): ReadonlyMap<string, CalendarEntry> => {
  const held = calendar.get(invite.uid);
  if (held && held.sequence > invite.sequence) return calendar;
  const after = new Map(calendar);
  if (invite.method === "cancel") after.delete(invite.uid);
  else {
    const { uid, sequence, recurrence, timeZone } = invite;
    after.set(uid, { uid, sequence, recurrence, timeZone });
  }
  return after;
};

export const makeFakeCalendarInviteSender = () => {
  const calendars = new Map<string, ReadonlyMap<string, CalendarEntry>>();
  let trouble: Trouble;

  const sender: CalendarInviteSender = {
    send: async (invite) => {
      if (trouble === "outage") return err("not-sent");
      if (trouble === "stall") return new Promise(() => {});
      if (trouble) throw trouble.breaks;
      for (const { address } of invite.to) {
        const key = address.toLowerCase();
        calendars.set(key, calendarAfter(calendars.get(key) ?? new Map<string, CalendarEntry>(), invite));
      }
      return ok(undefined);
    },
  };

  return {
    ...sender,
    calendarOf: (address: string): readonly CalendarEntry[] => [
      ...(calendars.get(address.toLowerCase())?.values() ?? []),
    ],
    simulateOutage: (on: boolean) => {
      trouble = on ? "outage" : undefined;
    },
    simulateStall: () => {
      trouble = "stall";
    },
    simulateBreakage: (error: Error) => {
      trouble = { breaks: error };
    },
  };
};

export type FakeCalendarInviteSender = ReturnType<typeof makeFakeCalendarInviteSender>;
