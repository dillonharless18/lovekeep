import { HouseholdId, MemberId, type MeetingScheduleSetting } from "@kin/shared";
import { describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import type { Identity } from "../sessions/core";
import { makeFakeCalendarInviteSender } from "./fake-calendar-invite-sender";
import { makeFakeMeetingSchedulesRepository } from "./fake-meeting-schedules-repository";
import { makeScheduling } from "./shell";

const now = new Date("2026-11-20T17:00:00Z");
const alex: Identity = { provider: "apple", subject: "apple-alex" };
const jordan: Identity = { provider: "apple", subject: "apple-jordan" };

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", email: "alex@example.com", identity: alex },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", email: "sam@example.com" },
  ],
};

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    { id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"), name: "Jordan", identity: jordan },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley", email: "riley@example.com" },
  ],
};

const everyOtherTuesday: MeetingScheduleSetting = {
  cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
  time: "19:00",
  timeZone: "America/New_York",
};

const setUp = (households: readonly Household[] = [alexAndSam, jordanAndRiley]) => {
  const calendars = makeFakeCalendarInviteSender();
  const meetingSchedulesRepository = makeFakeMeetingSchedulesRepository();
  const clock = makeFakeClock(now);
  const scheduling = makeScheduling({
    householdsRepository: makeFakeHouseholdsRepository(households),
    meetingSchedulesRepository,
    calendarInviteSender: calendars,
    clock,
  });
  return { scheduling, calendars, clock, meetingSchedulesRepository };
};

const valueOf = <T>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

describe("setScheduleFor", () => {
  it("sets the recurring slot and lists the upcoming Meetings", async () => {
    const { scheduling } = setUp();

    const saved = valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday));

    expect(saved.schedule.upcoming.slice(0, 2).map(({ date, time }) => ({ date, time }))).toEqual([
      { date: "2026-11-24", time: "19:00" },
      { date: "2026-12-08", time: "19:00" },
    ]);
    expect(valueOf(await scheduling.getScheduleFor(alex))).toEqual(saved.schedule);
  });

  it("puts the recurring Meeting in both Members' calendars", async () => {
    const { scheduling, calendars } = setUp();

    const saved = valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday));

    expect(saved.invites).toBe("sent");
    for (const address of ["alex@example.com", "sam@example.com"]) {
      expect(calendars.calendarOf(address)).toEqual([
        expect.objectContaining({
          recurrence: expect.objectContaining({
            rule: expect.objectContaining({ cadence: everyOtherTuesday.cadence, time: "19:00" }),
          }),
        }),
      ]);
    }
  });

  it("updates the one event in each calendar when the schedule changes", async () => {
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);

    await scheduling.setScheduleFor(alex, {
      ...everyOtherTuesday,
      cadence: { kind: "monthly", week: "first", weekday: "sunday" },
      time: "10:00",
    });

    const [event, ...others] = calendars.calendarOf("sam@example.com");
    expect(others).toEqual([]);
    expect(event?.recurrence.rule).toMatchObject({
      cadence: { kind: "monthly", week: "first", weekday: "sunday" },
      time: "10:00",
    });
  });

  it("keeps the schedule and says so when the invite couldn't go out", async () => {
    const { scheduling, calendars } = setUp();
    calendars.simulateOutage(true);

    const saved = valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday));

    expect(saved.invites).toBe("not-sent");
    expect((await scheduling.getScheduleFor(alex)).ok).toBe(true);
    expect(calendars.calendarOf("sam@example.com")).toEqual([]);
  });

  it("refuses before the Household is set up", async () => {
    const { scheduling } = setUp([]);

    expect(await scheduling.setScheduleFor(alex, everyOtherTuesday)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });
});

describe("getScheduleFor", () => {
  it("has no schedule until one is set, and shows only the caller's own", async () => {
    const { scheduling } = setUp();
    await scheduling.setScheduleFor(jordan, everyOtherTuesday);

    expect(await scheduling.getScheduleFor(alex)).toEqual({ ok: false, error: "no-meeting-schedule" });
  });
});

describe("changeOccurrenceFor", () => {
  it("skips one week, in the list and in the calendars, leaving the recurrence alone", async () => {
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);

    const saved = valueOf(await scheduling.changeOccurrenceFor(alex, "2026-12-08", { kind: "skip" }));

    expect(saved.schedule.upcoming[1]).toMatchObject({ occurrence: "2026-12-08", status: "skipped" });
    expect(saved.schedule.cadence).toEqual(everyOtherTuesday.cadence);
    expect(calendars.calendarOf("sam@example.com")[0]?.recurrence.changes).toEqual([
      { occurrence: "2026-12-08", kind: "skipped" },
    ]);
  });

  it("moves one week, in the list and in the calendars", async () => {
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);

    const saved = valueOf(
      await scheduling.changeOccurrenceFor(alex, "2026-11-24", { kind: "move", date: "2026-11-25", time: "18:00" }),
    );

    expect(saved.schedule.upcoming[0]).toMatchObject({ occurrence: "2026-11-24", date: "2026-11-25", status: "moved" });
    expect(calendars.calendarOf("alex@example.com")[0]?.recurrence.changes).toEqual([
      { occurrence: "2026-11-24", kind: "moved", date: "2026-11-25", time: "18:00" },
    ]);
  });

  it("refuses a day the schedule has no Meeting on", async () => {
    const { scheduling } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);

    expect(await scheduling.changeOccurrenceFor(alex, "2026-12-01", { kind: "skip" })).toEqual({
      ok: false,
      error: "not-an-occurrence",
    });
  });

  it("refuses when there's no schedule", async () => {
    const { scheduling } = setUp();

    expect(await scheduling.changeOccurrenceFor(alex, "2026-12-01", { kind: "skip" })).toEqual({
      ok: false,
      error: "no-meeting-schedule",
    });
  });
});

describe("householdData", () => {
  it("takes the Meetings off every calendar holding the invite when the Household is deleted", async () => {
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);
    await scheduling.setScheduleFor(jordan, everyOtherTuesday);

    await scheduling.householdData.deleteHouseholdData(alexAndSam);

    expect(calendars.calendarOf("alex@example.com")).toEqual([]);
    expect(calendars.calendarOf("sam@example.com")).toEqual([]);
    expect(calendars.calendarOf("riley@example.com")).toHaveLength(1);
  });

  it.each([
    ["can't go out", (calendars: ReturnType<typeof setUp>["calendars"]) => calendars.simulateOutage(true)],
    ["never settles", (calendars: ReturnType<typeof setUp>["calendars"]) => calendars.simulateStall()],
    [
      "breaks in a way the adapter doesn't know",
      (calendars: ReturnType<typeof setUp>["calendars"]) => calendars.simulateBreakage(new Error("socket hang up")),
    ],
  ])("deletes the schedule without waiting when the cancel %s", async (_, trouble) => {
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);
    trouble(calendars);

    await scheduling.householdData.deleteHouseholdData(alexAndSam);

    expect(await scheduling.getScheduleFor(alex)).toEqual({ ok: false, error: "no-meeting-schedule" });
  });
});

describe("the daily invite budget", () => {
  it("keeps changing the schedule but stops sending invites once the day's budget is spent", async () => {
    const { scheduling, calendars } = setUp();
    const saves = [];
    for (let i = 0; i < 11; i++) {
      saves.push(valueOf(await scheduling.setScheduleFor(alex, { ...everyOtherTuesday, time: `${10 + i}:00` })));
    }

    expect(saves.slice(0, 10).map(({ invites }) => invites)).toEqual(Array(10).fill("sent"));
    expect(saves[10]?.invites).toBe("over-budget");
    expect(saves[10]?.schedule.time).toBe("20:00");
    expect(calendars.calendarOf("sam@example.com")[0]?.recurrence.rule.time).toBe("19:00");
  });

  it("sends again a day later", async () => {
    const { scheduling, clock } = setUp();
    for (let i = 0; i < 11; i++) await scheduling.setScheduleFor(alex, everyOtherTuesday);

    clock.set(new Date(now.getTime() + 24 * 60 * 60 * 1000));

    expect(valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday)).invites).toBe("sent");
  });
});

describe("dates far ahead", () => {
  it("refuses a first Meeting more than a year ahead", async () => {
    const { scheduling } = setUp();

    expect(await scheduling.setScheduleFor(alex, { ...everyOtherTuesday, startsOn: "9999-12-28" })).toEqual({
      ok: false,
      error: "too-far-ahead",
    });
  });
});
