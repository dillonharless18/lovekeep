import { changeOccurrence, type MeetingRecurrence } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { CalendarInviteRequest } from "./core";
import { toICalendar } from "./icalendar";
import { recurrenceOf as recurrenceAt, type SettingInZone } from "./recurrence-for-tests";

const now = new Date("2026-11-20T17:00:00Z");
const organizer = "DoNotReply@0f1e2d3c-4b5a-4968-8776-655443322110.azurecomm.net";

const everyOtherTuesday: SettingInZone = {
  cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
  time: "19:00",
  timeZone: "America/New_York",
};

const recurrenceOf = (setting: SettingInZone) => recurrenceAt(setting, now);

const change = (
  recurrence: MeetingRecurrence,
  ...changes: Parameters<typeof changeOccurrence>[2 | 3][]
): MeetingRecurrence => {
  let changed = recurrence;
  for (let i = 0; i < changes.length; i += 2) {
    const result = changeOccurrence(changed, everyOtherTuesday.timeZone, changes[i] as string, changes[i + 1] as never, now);
    if (!result.ok) throw new Error(result.error);
    changed = result.value;
  }
  return changed;
};

const inviteFor = (
  recurrence: MeetingRecurrence,
  overrides: Partial<CalendarInviteRequest> = {},
): CalendarInviteRequest => ({
  method: "request",
  uid: "meeting-schedule-3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f@kin",
  sequence: 3,
  recurrence,
  timeZone: everyOtherTuesday.timeZone,
  to: [
    { address: "alex@example.com", name: "Alex" },
    { address: "sam@example.com", name: "Sam, the \"best\"; partner" },
  ],
  language: "en",
  sentAt: now,
  ...overrides,
});

const linesOf = (ics: string) => ics.replace(/\r\n /g, "").split("\r\n");

const components = (ics: string, name: string) => {
  const found: string[][] = [];
  let current: string[] | undefined;
  for (const line of linesOf(ics)) {
    if (line === `BEGIN:${name}`) current = [];
    else if (line === `END:${name}`) {
      if (current) found.push(current);
      current = undefined;
    } else current?.push(line);
  }
  return found;
};

describe("toICalendar", () => {
  it("writes a recurring event every other Tuesday at 19:00 New York time", () => {
    const ics = toICalendar(inviteFor(recurrenceOf(everyOtherTuesday)), { organizer });

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(linesOf(ics)).toEqual(
      expect.arrayContaining(["VERSION:2.0", "METHOD:REQUEST", "PRODID:-//Kin//Meeting Schedule//EN"]),
    );
    const [event, ...others] = components(ics, "VEVENT");
    expect(others).toEqual([]);
    expect(event).toEqual([
      "UID:meeting-schedule-3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f@kin",
      "SEQUENCE:3",
      "DTSTAMP:20261120T170000Z",
      "DTSTART;TZID=America/New_York:20261124T190000",
      "DURATION:PT60M",
      "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU",
      "SUMMARY:Kin meeting",
      "DESCRIPTION:Your Kin meeting. Open Kin to see what's on the agenda.",
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      `ORGANIZER;CN=Kin:mailto:${organizer}`,
      "ATTENDEE;CN=Alex;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:alex@example.com",
      "ATTENDEE;CN=\"Sam, the 'best'; partner\";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:sam@example.com",
    ]);
  });

  it("repeats monthly on the Nth or last weekday", () => {
    const first = toICalendar(
      inviteFor(recurrenceOf({ ...everyOtherTuesday, cadence: { kind: "monthly", week: "first", weekday: "sunday" } })),
      { organizer },
    );
    const last = toICalendar(
      inviteFor(recurrenceOf({ ...everyOtherTuesday, cadence: { kind: "monthly", week: "last", weekday: "friday" } })),
      { organizer },
    );

    expect(linesOf(first)).toContain("RRULE:FREQ=MONTHLY;BYDAY=1SU");
    expect(linesOf(last)).toContain("RRULE:FREQ=MONTHLY;BYDAY=-1FR");
  });

  it("describes New York's daylight-saving rules, so the local time holds", () => {
    const ics = toICalendar(inviteFor(recurrenceOf(everyOtherTuesday)), { organizer });

    const [zone] = components(ics, "VTIMEZONE");
    expect(zone?.[0]).toBe("TZID:America/New_York");
    expect(components(ics, "DAYLIGHT")).toEqual([
      ["DTSTART:20250309T020000", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0400", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU"],
    ]);
    expect(components(ics, "STANDARD")).toEqual([
      ["DTSTART:20251102T020000", "TZOFFSETFROM:-0400", "TZOFFSETTO:-0500", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU"],
    ]);
  });

  it("describes a southern zone's last-Sunday rule, and a zone with no daylight saving", () => {
    const inZone = (timeZone: string) =>
      toICalendar(inviteFor(recurrenceOf({ ...everyOtherTuesday, timeZone }), { timeZone }), { organizer });
    const sydney = inZone("Australia/Sydney");
    const tokyo = inZone("Asia/Tokyo");

    expect(components(sydney, "STANDARD")).toEqual([
      ["DTSTART:20250406T030000", "TZOFFSETFROM:+1100", "TZOFFSETTO:+1000", "RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU"],
    ]);
    expect(components(sydney, "DAYLIGHT")).toEqual([
      ["DTSTART:20251005T020000", "TZOFFSETFROM:+1000", "TZOFFSETTO:+1100", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU"],
    ]);
    expect(components(tokyo, "STANDARD")).toEqual([
      ["DTSTART:19700101T000000", "TZOFFSETFROM:+0900", "TZOFFSETTO:+0900"],
    ]);
    expect(components(tokyo, "DAYLIGHT")).toEqual([]);
  });

  it("leaves out a skipped Meeting, and moves a moved one, under the same UID", () => {
    const changed = change(
      recurrenceOf(everyOtherTuesday),
      "2026-12-08",
      { kind: "skip" },
      "2026-12-22",
      { kind: "move", date: "2026-12-23", time: "18:30" },
    );

    const [series, moved, ...others] = components(toICalendar(inviteFor(changed), { organizer }), "VEVENT");

    expect(series).toContain("EXDATE;TZID=America/New_York:20261208T190000");
    expect(others).toEqual([]);
    expect(moved).toEqual(
      expect.arrayContaining([
        "UID:meeting-schedule-3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f@kin",
        "SEQUENCE:3",
        "RECURRENCE-ID;TZID=America/New_York:20261222T190000",
        "DTSTART;TZID=America/New_York:20261223T183000",
        "DURATION:PT60M",
      ]),
    );
    expect(moved).not.toContainEqual(expect.stringMatching(/^RRULE/));
  });

  it("refuses to write a zone that isn't one Kin lists, so nothing unescaped reaches TZID", () => {
    const smuggled = inviteFor(recurrenceOf(everyOtherTuesday), { timeZone: "Europe/London\r\nATTACH:http://x" });
    const knownOnlyToIntl = inviteFor(recurrenceOf(everyOtherTuesday), { timeZone: "US/Eastern" });

    expect(() => toICalendar(smuggled, { organizer })).toThrow();
    expect(() => toICalendar(knownOnlyToIntl, { organizer })).toThrow();
  });

  it("cancels the whole series by UID without any schedule fields", () => {
    const { uid, language, sentAt } = inviteFor(recurrenceOf(everyOtherTuesday));
    const ics = toICalendar(
      { method: "cancel", scope: "series", uid, sequence: 4, language, sentAt, to: [{ address: "sam@example.com", name: "Sam" }] },
      { organizer },
    );

    expect(linesOf(ics)).toContain("METHOD:CANCEL");
    expect(components(ics, "VTIMEZONE")).toEqual([]);
    expect(components(ics, "VEVENT")).toEqual([[
      `UID:${uid}`,
      "SEQUENCE:4",
      "DTSTAMP:20261120T170000Z",
      `ORGANIZER;CN=Kin:mailto:${organizer}`,
      "ATTENDEE;CN=Sam;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:sam@example.com",
      "STATUS:CANCELLED",
    ]]);
  });

  it("folds long lines at 75 octets without splitting a character", () => {
    const ics = toICalendar(
      inviteFor(recurrenceOf(everyOtherTuesday), { to: [{ address: "zoe@example.com", name: "Zoë ".repeat(30).trim() }] }),
      { organizer },
    );

    for (const line of ics.split("\r\n")) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
    expect(linesOf(ics)).toContainEqual(expect.stringContaining(`CN=${"Zoë ".repeat(30).trim()};`));
  });
});
