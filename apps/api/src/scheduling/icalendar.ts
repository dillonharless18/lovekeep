import {
  DAY_MS,
  MEETING_LENGTH_MINUTES,
  MINUTE_MS,
  TimeZone,
  WEEKDAYS,
  offsetMinutesAt,
  translations,
  type LocalDate,
  type LocalTime,
  type MeetingCadence,
  type MeetingRule,
  type Weekday,
} from "@kin/shared";
import type { CalendarInvite, InviteRecipient } from "./core";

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

const onClock = (timeZone: TimeZone, date: LocalDate, time: LocalTime) =>
  `TZID=${timeZone}:${localDateTime(date, time)}`;

const utcStamp = (instant: Date) =>
  `${instant.toISOString().slice(0, 19).replaceAll("-", "").replaceAll(":", "")}Z`;

// RFC 5545 §3.3.11: TEXT escapes backslashes, semicolons, commas and line breaks.
const text = (value: string) =>
  value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

// RFC 5545 §3.2: a parameter value can't hold a double quote or a line break,
// and is quoted when it holds a separator.
const parameter = (value: string) => {
  const clean = value.replace(/"/g, "'").replace(/[\r\n]+/g, " ");
  return /[;:,]/.test(clean) ? `"${clean}"` : clean;
};

const attendee = ({ address, name }: InviteRecipient) =>
  `ATTENDEE;CN=${parameter(name)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${address}`;

const offsetText = (minutes: number) => {
  const sign = minutes < 0 ? "-" : "+";
  const whole = Math.abs(minutes);
  return `${sign}${String(Math.floor(whole / 60)).padStart(2, "0")}${String(whole % 60).padStart(2, "0")}`;
};

type Transition = { readonly at: number; readonly from: number; readonly to: number };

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

// Assumes each change repeats yearly on the same weekday of the month, true of
// nearly every zone; calendars that know the IANA name use their own rules.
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

// RFC 5545 §3.6.5: an observance applies only after its DTSTART, so the
// observances start the year before the first Meeting.
const timeZoneComponent = (rule: MeetingRule, timeZone: TimeZone) => {
  const year = Number(rule.firstOn.slice(0, 4)) - 1;
  const transitions = transitionsIn(timeZone, year);
  const offset = offsetMinutesAt(timeZone, new Date(Date.UTC(year, 0, 1)));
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
  return ["BEGIN:VTIMEZONE", `TZID:${timeZone}`, ...observances, "END:VTIMEZONE"];
};

// RFC 5545 §3.1: lines fold after 75 octets. Folding between characters keeps
// UTF-8 whole.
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
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kin//Meeting Schedule//EN",
    "CALSCALE:GREGORIAN",
    invite.method === "cancel" ? "METHOD:CANCEL" : "METHOD:REQUEST",
    ...eventComponents(invite, options.organizer),
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
};

const eventComponents = (invite: CalendarInvite, organizer: string): readonly string[] => {
  const common = [
    `UID:${invite.uid}`,
    `SEQUENCE:${invite.sequence}`,
    `DTSTAMP:${utcStamp(invite.sentAt)}`,
  ];
  const people = [
    `ORGANIZER;CN=${parameter(translations[invite.language].onboarding.title)}:mailto:${organizer}`,
    ...invite.to.map(attendee),
  ];
  if (invite.method === "cancel") {
    // RFC 5546 §3.2.5 matches a series by UID and forbids STATUS when removing specific attendees.
    return [
      "BEGIN:VEVENT",
      ...common,
      ...people,
      ...(invite.scope === "series" ? ["STATUS:CANCELLED"] : []),
      "END:VEVENT",
    ];
  }

  const { rule, changes } = invite.recurrence;
  // TZID goes into the calendar unescaped, so only a listed zone may reach it.
  const timeZone = TimeZone.parse(invite.timeZone);
  const strings = translations[invite.language].calendarInvite;
  const details = [`DURATION:PT${MEETING_LENGTH_MINUTES}M`];
  const description = [
    `SUMMARY:${text(strings.title)}`,
    `DESCRIPTION:${text(strings.description)}`,
    "STATUS:CONFIRMED",
    "TRANSP:OPAQUE",
  ];

  const series = [
    "BEGIN:VEVENT",
    ...common,
    `DTSTART;${onClock(timeZone, rule.firstOn, rule.time)}`,
    ...details,
    repeatRule(rule.cadence),
    ...changes
      .filter(({ kind }) => kind === "skipped")
      .map(({ occurrence }) => `EXDATE;${onClock(timeZone, occurrence, rule.time)}`),
    ...description,
    ...people,
    "END:VEVENT",
  ];

  const moved = changes.flatMap((change) =>
    change.kind === "moved"
      ? [
          "BEGIN:VEVENT",
          ...common,
          `RECURRENCE-ID;${onClock(timeZone, change.occurrence, rule.time)}`,
          `DTSTART;${onClock(timeZone, change.date, change.time)}`,
          ...details,
          ...description,
          ...people,
          "END:VEVENT",
        ]
      : [],
  );

  return [...timeZoneComponent(rule, timeZone), ...series, ...moved];
};
