import { err, ok, type MeetingRecurrence } from "@kin/shared";
import type { CalendarInviteSender } from "./ports";

// An event as it sits in someone's calendar.
export type CalendarEntry = {
  readonly uid: string;
  readonly sequence: number;
  readonly recurrence: MeetingRecurrence;
};

// Each email address's calendar, as a calendar app keeps it: a request adds
// the event or replaces an older one with the same UID, a cancel removes it,
// and an invite older than the one held changes nothing.
export const makeFakeCalendarInviteSender = () => {
  const calendars = new Map<string, ReadonlyMap<string, CalendarEntry>>();
  let outage = false;

  const sender: CalendarInviteSender = {
    send: async (invite) => {
      if (outage) return err("not-sent");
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
    // While on, nothing goes out, as when the email service is down.
    simulateOutage: (on: boolean) => {
      outage = on;
    },
  };
};

export type FakeCalendarInviteSender = ReturnType<typeof makeFakeCalendarInviteSender>;
