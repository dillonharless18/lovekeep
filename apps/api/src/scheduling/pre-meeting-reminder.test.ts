import { changeOccurrence, MAX_OCCURRENCE_CHANGES, ReminderId, type LocalDate, type MeetingRecurrence } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import type { Reminder } from "../reminders/core";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { PRE_MEETING_REMINDER_KEY, preMeetingReminderFor, withoutPreMeetingReminder } from "./pre-meeting-reminder";
import { recurrenceOf } from "./recurrence-for-tests";

const fridayNoonInNewYork = new Date("2026-11-20T17:00:00Z");
const tuesdaysAtSeven = recurrenceOf(
  {
    cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
    time: "19:00",
    timeZone: "America/New_York",
  },
  fridayNoonInNewYork,
);
const halfAnHourBeforeTuesdaysMeeting = new Date("2026-11-24T23:30:00Z");
const halfAnHourBeforeTheOneAfter = new Date("2026-12-01T23:30:00Z");
const meetingSoon = { title: "Your Lovekeep meeting is soon", body: "It starts at 7:00 PM. Time to sit down together." };

const heldFor = (dueAt: Date, notification = meetingSoon): Reminder => ({
  id: ReminderId.parse("00000000-0000-4000-8000-000000000001"),
  householdId: alexAndSam.id,
  key: PRE_MEETING_REMINDER_KEY,
  memberIds: alexAndSam.members.map((member) => member.id),
  dueAt,
  notification,
});

const changed = (
  recurrence: MeetingRecurrence,
  ...args: [Parameters<typeof changeOccurrence>[2], Parameters<typeof changeOccurrence>[3]]
): MeetingRecurrence => {
  const result = changeOccurrence(recurrence, "America/New_York", ...args, fridayNoonInNewYork);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

const plan = (input: { recurrence?: MeetingRecurrence; held?: Reminder; now?: Date; household?: Household }) =>
  preMeetingReminderFor({
    household: input.household ?? alexAndSam,
    recurrence: input.recurrence ?? tuesdaysAtSeven,
    ...(input.held ? { held: input.held } : {}),
    now: input.now ?? fridayNoonInNewYork,
  });

const dueAtOf = (decision: ReturnType<typeof plan>) => (decision.kind === "schedule" ? decision.request.dueAt : undefined);

describe("preMeetingReminderFor", () => {
  it("reminds every Member half an hour before the next Meeting, at its local time", () => {
    expect(plan({})).toEqual({
      kind: "schedule",
      request: { key: PRE_MEETING_REMINDER_KEY, dueAt: halfAnHourBeforeTuesdaysMeeting, notification: meetingSoon },
    });
  });

  it("reminds before the Meeting after a skipped one", () => {
    const skipped = changed(tuesdaysAtSeven, "2026-11-24", { kind: "skip" });

    expect(dueAtOf(plan({ recurrence: skipped }))).toEqual(halfAnHourBeforeTheOneAfter);
  });

  it("reminds before a moved Meeting at its new day and time", () => {
    const moved = changed(tuesdaysAtSeven, "2026-11-24", { kind: "move", date: "2026-11-23", time: "20:15" });

    expect(plan({ recurrence: moved })).toEqual({
      kind: "schedule",
      request: {
        key: PRE_MEETING_REMINDER_KEY,
        dueAt: new Date("2026-11-24T00:45:00Z"),
        notification: { ...meetingSoon, body: "It starts at 8:15 PM. Time to sit down together." },
      },
    });
  });

  it("reminds before the Meeting after next once the next one's reminder time has passed with none held", () => {
    const tenMinutesBeforeTuesdaysMeeting = new Date("2026-11-24T23:50:00Z");

    expect(dueAtOf(plan({ now: tenMinutesBeforeTuesdaysMeeting }))).toEqual(halfAnHourBeforeTheOneAfter);
  });

  it("keeps the Meeting's local time in the Household's zone", () => {
    const inTokyo: Household = { ...alexAndSam, timeZone: "Asia/Tokyo" };

    expect(plan({ household: inTokyo })).toEqual({
      kind: "schedule",
      request: { key: PRE_MEETING_REMINDER_KEY, dueAt: new Date("2026-11-24T09:30:00Z"), notification: meetingSoon },
    });
  });

  it("keeps a held reminder that is already due, so it still goes out", () => {
    const thirtySecondsAfterItsTime = new Date("2026-11-24T23:30:30Z");

    expect(plan({ held: heldFor(halfAnHourBeforeTuesdaysMeeting), now: thirtySecondsAfterItsTime })).toEqual({
      kind: "keep",
    });
  });

  it("keeps a held reminder due this very moment", () => {
    expect(plan({ held: heldFor(halfAnHourBeforeTuesdaysMeeting), now: halfAnHourBeforeTuesdaysMeeting })).toEqual({
      kind: "keep",
    });
  });

  it("writes nothing when the held reminder is already the one it would schedule", () => {
    expect(plan({ held: heldFor(halfAnHourBeforeTuesdaysMeeting) })).toEqual({ kind: "keep" });
  });

  it("replaces a held reminder not yet due when the next Meeting has changed", () => {
    const skipped = changed(tuesdaysAtSeven, "2026-11-24", { kind: "skip" });

    expect(dueAtOf(plan({ recurrence: skipped, held: heldFor(halfAnHourBeforeTuesdaysMeeting) }))).toEqual(
      halfAnHourBeforeTheOneAfter,
    );
  });

  it("replaces a held reminder whose text has changed", () => {
    const decision = plan({ held: heldFor(halfAnHourBeforeTuesdaysMeeting, { ...meetingSoon, title: "Lovekeep" }) });

    expect(decision).toEqual(expect.objectContaining({ kind: "schedule" }));
  });

  it("finds the next Meeting past one under way and every skipped one", () => {
    const tenMinutesBeforeTuesdaysMeeting = new Date("2026-11-24T23:50:00Z");
    const weekAfter = (weeks: number) =>
      new Date(Date.UTC(2026, 11, 1 + 7 * weeks)).toISOString().slice(0, 10) as LocalDate;
    const everySkipAllowed: MeetingRecurrence = {
      ...tuesdaysAtSeven,
      changes: Array.from({ length: MAX_OCCURRENCE_CHANGES }, (_, week) => ({
        occurrence: weekAfter(week),
        kind: "skipped" as const,
      })),
    };

    const decision = plan({ recurrence: everySkipAllowed, now: tenMinutesBeforeTuesdaysMeeting });

    expect(dueAtOf(decision)?.toISOString().slice(0, 10)).toBe(weekAfter(MAX_OCCURRENCE_CHANGES));
  });
});

describe("withoutPreMeetingReminder", () => {
  it("leaves out each Household already holding a pre-meeting reminder", () => {
    const recurrences = [
      { householdId: alexAndSam.id, recurrence: tuesdaysAtSeven },
      { householdId: jordanAndRiley.id, recurrence: tuesdaysAtSeven },
    ];

    expect(withoutPreMeetingReminder(recurrences, new Set([alexAndSam.id]))).toEqual([
      { householdId: jordanAndRiley.id, recurrence: tuesdaysAtSeven },
    ]);
  });
});
