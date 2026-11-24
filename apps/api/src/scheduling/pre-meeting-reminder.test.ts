import { changeOccurrence, type MeetingRecurrence } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { alexAndSam } from "../testing/households";
import { PRE_MEETING_REMINDER_KEY, preMeetingReminderFor } from "./pre-meeting-reminder";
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

const changed = (
  recurrence: MeetingRecurrence,
  ...args: [Parameters<typeof changeOccurrence>[2], Parameters<typeof changeOccurrence>[3]]
): MeetingRecurrence => {
  const result = changeOccurrence(recurrence, "America/New_York", ...args, fridayNoonInNewYork);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

describe("preMeetingReminderFor", () => {
  it("reminds every Member half an hour before the next Meeting, at its local time", () => {
    expect(preMeetingReminderFor(alexAndSam, tuesdaysAtSeven, fridayNoonInNewYork)).toEqual({
      key: PRE_MEETING_REMINDER_KEY,
      for: { kind: "household" },
      dueAt: halfAnHourBeforeTuesdaysMeeting,
      notification: { title: "Your Kin meeting is soon", body: "It starts at 7:00 PM. Time to sit down together." },
    });
  });

  it("reminds before the Meeting after a skipped one", () => {
    const skipped = changed(tuesdaysAtSeven, "2026-11-24", { kind: "skip" });

    expect(preMeetingReminderFor(alexAndSam, skipped, fridayNoonInNewYork).dueAt).toEqual(
      new Date("2026-12-01T23:30:00Z"),
    );
  });

  it("reminds before a moved Meeting at its new day and time", () => {
    const moved = changed(tuesdaysAtSeven, "2026-11-24", { kind: "move", date: "2026-11-23", time: "20:15" });

    const reminder = preMeetingReminderFor(alexAndSam, moved, fridayNoonInNewYork);

    expect(reminder.dueAt).toEqual(new Date("2026-11-24T00:45:00Z"));
    expect(reminder.notification.body).toBe("It starts at 8:15 PM. Time to sit down together.");
  });

  it("reminds before the Meeting after next once the next one's reminder time has passed", () => {
    const tenMinutesBeforeTuesdaysMeeting = new Date("2026-11-24T23:50:00Z");

    expect(preMeetingReminderFor(alexAndSam, tuesdaysAtSeven, tenMinutesBeforeTuesdaysMeeting).dueAt).toEqual(
      new Date("2026-12-01T23:30:00Z"),
    );
  });

  it("reminds before the Meeting after next when it is already the next one's reminder time", () => {
    expect(preMeetingReminderFor(alexAndSam, tuesdaysAtSeven, halfAnHourBeforeTuesdaysMeeting).dueAt).toEqual(
      new Date("2026-12-01T23:30:00Z"),
    );
  });

  it("keeps the Meeting's local time in the Household's zone", () => {
    const inTokyo: Household = { ...alexAndSam, timeZone: "Asia/Tokyo" };

    const reminder = preMeetingReminderFor(inTokyo, tuesdaysAtSeven, fridayNoonInNewYork);

    expect(reminder.dueAt).toEqual(new Date("2026-11-24T09:30:00Z"));
    expect(reminder.notification.body).toBe("It starts at 7:00 PM. Time to sit down together.");
  });
});
