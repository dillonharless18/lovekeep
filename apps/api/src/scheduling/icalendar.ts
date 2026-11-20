import {
  MEETING_LENGTH_MINUTES,
  WEEKDAYS,
  offsetMinutesAt,
  translations,
  type LocalDate,
  type LocalTime,
  type MeetingCadence,
  type MeetingRule,
  type TimeZone,
  type Weekday,
} from "@kin/shared";
import type { CalendarInvite, InviteRecipient } from "./core";

// Kin's own iCalendar (RFC 5545) invite for a Household's Meeting Schedule.
// Every invite has the schedule's UID and a higher SEQUENCE than the last, so
// calendars update the one event. Times are on the Household's clock with a
// TZID, so Meetings keep their local time across daylight-saving changes.

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

const BYDAY: Readonly<Record<Weekday, string>> = {
  sunday: "SU",
  monday: "MO",
  tuesday: "TU",
  wednesday: "WE",
  thursday: "TH",
  friday: "FR",
  saturday: "SA",
};

const WEEK_NUMBER = { first: 1, second: 2, third: 3, fourth: 4, last: -1 } as const;

const repeatRule = (cadence: MeetingCadence) =>
  cadence.kind === "every-n-weeks"
    ? `RRULE:FREQ=WEEKLY;INTERVAL=${cadence.interval};BYDAY=${BYDAY[cadence.weekday]}`
    : `RRULE:FREQ=MONTHLY;BYDAY=${WEEK_NUMBER[cadence.week]}${BYDAY[cadence.weekday]}`;

const localDateTime = (date: LocalDate, time: LocalTime) =>
  `${date.replaceAll("-", "")}T${time.replace(":", "")}00`;

const onClock = (rule: MeetingRule, date: LocalDate, time: LocalTime) =>
  `TZID=${rule.timeZone}:${localDateTime(date, time)}`;

const utcStamp = (instant: Date) =>
  `${instant.toISOString().slice(0, 19).replaceAll("-", "").replaceAll(":", "")}Z`;

// TEXT values escape backslashes, semicolons, commas and line breaks.
const text = (value: string) =>
  value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

// A parameter value can't hold a double quote or a line break, and is quoted
// when it holds a separator.
const parameter = (value: string) => {
  const clean = value.replace(/"/g, "'").replace(/[\r\n]+/g, " ");
  return /[;:,]/.test(clean) ? `"${clean}"` : clean;
};

const attendee = ({ address, name }: InviteRecipient) =>
  `ATTENDEE;CN=${parameter(name)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${address}`;

// --- VTIMEZONE, built from the zone's offsets ---

const offsetText = (minutes: number) => {
  const sign = minutes < 0 ? "-" : "+";
  const whole = Math.abs(minutes);
  return `${sign}${String(Math.floor(whole / 60)).padStart(2, "0")}${String(whole % 60).padStart(2, "0")}`;
};

type Transition = { readonly at: number; readonly from: number; readonly to: number };

// The instants in a year when the zone's offset changes, found by checking
// each day and narrowing down to the minute.
const transitionsIn = (timeZone: TimeZone, year: number): readonly Transition[] => {
  const offsetAt = (ms: number) => offsetMinutesAt(timeZone, new Date(ms));
  const found: Transition[] = [];
  const end = Date.UTC(year + 1, 0, 1);
  for (let day = Date.UTC(year, 0, 1); day < end; day += DAY_MS) {
    const from = offsetAt(day);
    const to = offsetAt(day + DAY_MS);
    if (from === to) continue;
    let low = day;
    let high = day + DAY_MS;
    while (high - low > MINUTE_MS) {
      const middle = low + Math.floor((high - low) / 2 / MINUTE_MS) * MINUTE_MS;
      if (offsetAt(middle) === from) low = middle;
      else high = middle;
    }
    found.push({ at: high, from, to });
  }
  return found;
};

// One observance (standard or daylight time), starting at the transition and
// repeating yearly on the same weekday of the month. That holds for nearly
// every zone; calendars that know the IANA name use their own rules anyway.
const observance = ({ at, from, to }: Transition) => {
  const local = new Date(at + from * MINUTE_MS);
  const day = local.getUTCDate();
  const daysInMonth = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  const week = day + 7 > daysInMonth ? -1 : Math.ceil(day / 7);
  const weekday = BYDAY[WEEKDAYS[local.getUTCDay()] ?? "sunday"];
  const name = to > from ? "DAYLIGHT" : "STANDARD";
  return [
    `BEGIN:${name}`,
    `DTSTART:${utcStamp(local).slice(0, -1)}`,
    `TZOFFSETFROM:${offsetText(from)}`,
    `TZOFFSETTO:${offsetText(to)}`,
    `RRULE:FREQ=YEARLY;BYMONTH=${local.getUTCMonth() + 1};BYDAY=${week}${weekday}`,
    `END:${name}`,
  ];
};

// The zone as of the year before the first Meeting, so every Meeting falls
// after the observances start.
const timeZoneComponent = (rule: MeetingRule) => {
  const year = Number(rule.firstOn.slice(0, 4)) - 1;
  const transitions = transitionsIn(rule.timeZone, year);
  const offset = offsetMinutesAt(rule.timeZone, new Date(Date.UTC(year, 0, 1)));
  const observances =
    transitions.length > 0
      ? transitions.flatMap(observance)
      : [
          "BEGIN:STANDARD",
          "DTSTART:19700101T000000",
          `TZOFFSETFROM:${offsetText(offset)}`,
          `TZOFFSETTO:${offsetText(offset)}`,
          "END:STANDARD",
        ];
  return ["BEGIN:VTIMEZONE", `TZID:${rule.timeZone}`, ...observances, "END:VTIMEZONE"];
};

// --- Lines ---

// Lines longer than 75 octets continue on the next line after a space, split
// between characters, never inside one.
const fold = (line: string) => {
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  for (const character of line) {
    const size = Buffer.byteLength(character, "utf8");
    const limit = parts.length === 0 ? 75 : 74;
    if (octets + size > limit) {
      parts.push(current);
      current = "";
      octets = 0;
    }
    current += character;
    octets += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
};

export const toICalendar = (invite: CalendarInvite, options: { readonly organizer: string }): string => {
  const { rule, changes } = invite.recurrence;
  const strings = translations[invite.language].calendarInvite;
  const cancelled = invite.method === "cancel";

  // What every component of the event carries.
  const common = [
    `UID:${invite.uid}`,
    `SEQUENCE:${invite.sequence}`,
    `DTSTAMP:${utcStamp(invite.sentAt)}`,
  ];
  const details = [`DURATION:PT${MEETING_LENGTH_MINUTES}M`];
  const people = [
    `SUMMARY:${text(strings.title)}`,
    `DESCRIPTION:${text(strings.description)}`,
    `STATUS:${cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "TRANSP:OPAQUE",
    `ORGANIZER;CN=Kin:mailto:${options.organizer}`,
    ...invite.to.map(attendee),
  ];

  const series = [
    "BEGIN:VEVENT",
    ...common,
    `DTSTART;${onClock(rule, rule.firstOn, rule.time)}`,
    ...details,
    repeatRule(rule.cadence),
    ...changes
      .filter(({ kind }) => kind === "skipped")
      .map(({ occurrence }) => `EXDATE;${onClock(rule, occurrence, rule.time)}`),
    ...people,
    "END:VEVENT",
  ];

  // A cancel removes the whole series, moved Meetings with it.
  const moved = cancelled
    ? []
    : changes.flatMap((change) =>
        change.kind === "moved"
          ? [
              "BEGIN:VEVENT",
              ...common,
              `RECURRENCE-ID;${onClock(rule, change.occurrence, rule.time)}`,
              `DTSTART;${onClock(rule, change.date, change.time)}`,
              ...details,
              ...people,
              "END:VEVENT",
            ]
          : [],
      );

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kin//Meeting Schedule//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${cancelled ? "CANCEL" : "REQUEST"}`,
    ...timeZoneComponent(rule),
    ...series,
    ...moved,
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
};
