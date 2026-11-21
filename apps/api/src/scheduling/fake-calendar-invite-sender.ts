import { err, ok, type MeetingRecurrence, type TimeZone } from "@kin/shared";
import type { CalendarInviteSender } from "./ports";

export type CalendarEntry = {
  readonly uid: string;
  readonly sequence: number;
  readonly recurrence: MeetingRecurrence;
  readonly timeZone: TimeZone;
};

type Trouble = "outage" | "stall" | { readonly breaks: Error } | undefined;

export const makeFakeCalendarInviteSender = () => {
  const calendars = new Map<string, ReadonlyMap<string, CalendarEntry>>();
  let trouble: Trouble;

  const sender: CalendarInviteSender = {
    send: async (invite) => {
      if (trouble === "outage") return err("not-sent");
      if (trouble === "stall") return new Promise(() => {});
      if (trouble) throw trouble.breaks;
      for (const { address } of invite.to) {
        const calendar = new Map(calendars.get(address.toLowerCase()));
        const held = calendar.get(invite.uid);
        if (held && held.sequence > invite.sequence) continue;
        if (invite.method === "cancel") calendar.delete(invite.uid);
        else {
          calendar.set(invite.uid, {
            uid: invite.uid,
            sequence: invite.sequence,
            recurrence: invite.recurrence,
            timeZone: invite.timeZone,
          });
        }
        calendars.set(address.toLowerCase(), calendar);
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
