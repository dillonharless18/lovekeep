import { DAY_MS, HouseholdId, MemberId, type MeetingScheduleSetting } from "@kin/shared";
import { describe, expect, it, vi } from "vitest";
import { makeAgenda } from "../agenda/shell";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeHouseholds } from "../households/shell";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import type { Identity } from "../sessions/core";
import { remindersOnFakes } from "../testing/reminders";
import { makeFakeImportantDatesRepository } from "../important-dates/fake-important-dates-repository";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";
import { makeTopics } from "../topics/shell";
import { makeFakeCalendarInviteSender } from "./fake-calendar-invite-sender";
import { makeFakeInviteSendLedger } from "./fake-invite-send-ledger";
import type { CalendarInviteSender } from "./ports";
import { recipientsOf, type CalendarInvite } from "./core";
import { makeFakeMeetingSchedulesRepository } from "./fake-meeting-schedules-repository";
import { makeScheduling } from "./shell";

const now = new Date("2026-11-20T17:00:00Z");
const alex: Identity = { provider: "apple", subject: "apple-alex" };
const jordan: Identity = { provider: "apple", subject: "apple-jordan" };
const sam: Identity = { provider: "apple", subject: "apple-sam" };

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", email: "alex@example.com", identity: alex },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", email: "sam@example.com" },
  ],
};

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"), name: "Jordan", identity: jordan },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley", email: "riley@example.com" },
  ],
};

const [alexsMember, samsMember] = alexAndSam.members;
const alexAndSamWithoutEmails: Household = {
  ...alexAndSam,
  members: [
    { id: alexsMember.id, name: alexsMember.name, identity: alex },
    { id: samsMember.id, name: samsMember.name },
  ],
};

const everyOtherTuesday: MeetingScheduleSetting = {
  cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
  time: "19:00",
};

const setUp = (
  households: readonly Household[] = [alexAndSam, jordanAndRiley],
  sendingThrough: (
    calendars: ReturnType<typeof makeFakeCalendarInviteSender>,
    repository: ReturnType<typeof makeFakeMeetingSchedulesRepository>,
  ) => CalendarInviteSender = (calendars) => calendars,
) => {
  const calendars = makeFakeCalendarInviteSender();
  const meetingSchedulesRepository = makeFakeMeetingSchedulesRepository();
  const householdsRepository = makeFakeHouseholdsRepository(households);
  const clock = makeFakeClock(now);
  const inviteSendLedger = makeFakeInviteSendLedger();
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: sendingThrough(calendars, meetingSchedulesRepository),
    inviteSendLedger,
    reminders: remindersOnFakes(clock).reminders,
    clock,
  });
  return { scheduling, calendars, clock, meetingSchedulesRepository, householdsRepository, inviteSendLedger };
};

const CHANGES_IN_A_COUPLES_DAILY_BUDGET = 10;

const spendTheDaysBudget = async (scheduling: ReturnType<typeof setUp>["scheduling"]) => {
  for (let change = 0; change < CHANGES_IN_A_COUPLES_DAILY_BUDGET; change++) {
    await scheduling.setScheduleFor(alex, { ...everyOtherTuesday, time: `${10 + change}:00` });
  }
};

const anotherChange = { ...everyOtherTuesday, time: "21:15" };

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

  it("holds the Meetings, and the calendars' event, in the Household's time zone", async () => {
    const { scheduling, calendars } = setUp([{ ...alexAndSam, timeZone: "Europe/London" }]);

    const saved = valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday));

    expect(saved.schedule.timeZone).toBe("Europe/London");
    expect(saved.schedule.upcoming[0]).toMatchObject({ time: "19:00", startsAt: "2026-11-24T19:00:00.000Z" });
    expect(calendars.calendarOf("sam@example.com")).toEqual([expect.objectContaining({ timeZone: "Europe/London" })]);
  });

  it("sends nothing for a schedule saved before the zone moved to the Household, saved again as it was", async () => {
    const { scheduling, calendars, meetingSchedulesRepository } = setUp();
    const savedBeforeTheMove = {
      householdId: alexAndSam.id,
      recurrence: {
        rule: { cadence: everyOtherTuesday.cadence, time: "19:00", firstOn: "2026-11-24" },
        changes: [],
      },
      invite: { sequence: 4, holders: recipientsOf(alexAndSam), upToDate: true, timeZone: "America/New_York" },
    };
    await meetingSchedulesRepository.save(savedBeforeTheMove);

    const saved = valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday));

    expect(saved.invites).toBe("unchanged");
    expect(calendars.calendarOf("sam@example.com")).toEqual([]);
    expect(await meetingSchedulesRepository.find(alexAndSam.id)).toEqual(savedBeforeTheMove);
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

  it("removes the old address's event when a replacement address gets the updated schedule", async () => {
    const { scheduling, calendars, householdsRepository } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);
    const [oldEvent] = calendars.calendarOf("sam@example.com");
    await householdsRepository.updateMembers(alexAndSam.id, [{ id: samsMember.id, email: "corrected@example.com" }]);
    await householdsRepository.setTimeZone(alexAndSam.id, "Europe/London");

    const saved = valueOf(await scheduling.setScheduleFor(alex, anotherChange));

    expect(saved.invites).toBe("sent");
    expect(oldEvent?.sequence).toBe(0);
    expect(calendars.calendarOf("sam@example.com")).toEqual([]);
    expect(calendars.calendarOf("corrected@example.com")).toEqual([
      expect.objectContaining({
        uid: oldEvent?.uid,
        sequence: 1,
        timeZone: "Europe/London",
        recurrence: expect.objectContaining({ rule: expect.objectContaining({ time: anotherChange.time }) }),
      }),
    ]);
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

  it("never puts a Private Topic in any Member's calendar", async () => {
    const withSamLinked: Household = {
      ...alexAndSam,
      members: [alexsMember, { ...samsMember, identity: sam }],
    };
    const sent: CalendarInvite[] = [];
    const { scheduling, householdsRepository, clock } = setUp([withSamLinked], (calendars) => ({
      send: async (invite) => {
        // The fake calendar keeps only uid, sequence and recurrence, so the whole outgoing invite is captured here.
        sent.push(invite);
        return calendars.send(invite);
      },
    }));
    const topics = makeTopics({
      householdsRepository,
      topicsRepository: makeFakeTopicsRepository(),
      meetingsRepository: makeFakeMeetingsRepository(),
      idGenerator: makeFakeIdGenerator(),
      clock,
    });
    const added = await topics.addTopicFor(sam, { text: "Alex's birthday surprise", private: true });

    await scheduling.setScheduleFor(sam, everyOtherTuesday);

    expect(added.ok).toBe(true);
    expect(sent).toEqual([expect.objectContaining({ method: "request", to: recipientsOf(withSamLinked) })]);
    expect(JSON.stringify(sent)).not.toContain("birthday surprise");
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

describe("a Household in Tokyo whose calendars hold the invite in New York", () => {
  const setUpInTokyo = async () => {
    const { scheduling, meetingSchedulesRepository } = setUp([{ ...alexAndSam, timeZone: "Asia/Tokyo" }]);
    await meetingSchedulesRepository.save({
      householdId: alexAndSam.id,
      recurrence: { rule: { cadence: everyOtherTuesday.cadence, time: "19:00", firstOn: "2026-11-24" }, changes: [] },
      invite: { sequence: 4, holders: recipientsOf(alexAndSam), upToDate: true, timeZone: "America/New_York" },
    });
    return scheduling;
  };

  it("lists the Meetings at the Household's local time", async () => {
    const scheduling = await setUpInTokyo();

    const schedule = valueOf(await scheduling.getScheduleFor(alex));

    expect(schedule.timeZone).toBe("Asia/Tokyo");
    expect(schedule.upcoming[0]?.startsAt).toBe("2026-11-24T10:00:00.000Z");
  });

  it("starts a new recurring slot from the Household's today, which is already Saturday", async () => {
    const scheduling = await setUpInTokyo();
    const fridays = { cadence: { kind: "every-n-weeks", interval: 1, weekday: "friday" }, time: "19:00" } as const;

    const saved = valueOf(await scheduling.setScheduleFor(alex, fridays));

    expect(saved.schedule.firstOn).toBe("2026-11-27");
  });

  it("refuses to move a Meeting to a time already past in the Household's zone", async () => {
    const scheduling = await setUpInTokyo();
    const toFridayAfternoon = { kind: "move", date: "2026-11-20", time: "13:00" } as const;

    const moved = await scheduling.changeOccurrenceFor(alex, "2026-11-24", toFridayAfternoon);

    expect(moved).toEqual({ ok: false, error: "move-to-past" });
  });
});

describe("a Household moved to Tokyo while its invite couldn't go out", () => {
  const movedToTokyoWhileInvitesCantGoOut = async () => {
    const test = setUp();
    const households = makeHouseholds({
      householdsRepository: test.householdsRepository,
      idGenerator: makeFakeIdGenerator(),
      clock: test.clock,
      dataOwners: { beforeHousehold: [], afterHousehold: [] },
      timeZoneFollowers: [test.scheduling.timeZoneFollower],
    });
    const agenda = makeAgenda({
      householdsRepository: test.householdsRepository,
      topicsRepository: makeFakeTopicsRepository(),
      importantDatesRepository: makeFakeImportantDatesRepository(),
      meetingsRepository: makeFakeMeetingsRepository(),
      meetingSchedulesRepository: test.meetingSchedulesRepository,
      clock: test.clock,
    });
    await test.scheduling.setScheduleFor(alex, everyOtherTuesday);
    test.calendars.simulateOutage(true);
    valueOf(await households.updateHouseholdFor(alex, { members: [], timeZone: "Asia/Tokyo" }));
    const stored = await test.meetingSchedulesRepository.find(alexAndSam.id);
    if (stored?.invite.timeZone !== "America/New_York") throw new Error("The invite went out in Tokyo");
    return { ...test, agenda };
  };

  it("lists the Meetings at the Household's new local time", async () => {
    const { scheduling } = await movedToTokyoWhileInvitesCantGoOut();

    const schedule = valueOf(await scheduling.getScheduleFor(alex));

    expect(schedule.timeZone).toBe("Asia/Tokyo");
    expect(schedule.upcoming[0]?.startsAt).toBe("2026-11-24T10:00:00.000Z");
  });

  it("previews the next Meeting in the Household's new zone", async () => {
    const { agenda } = await movedToTokyoWhileInvitesCantGoOut();

    const previewed = valueOf(await agenda.previewAgendaFor(alex));

    expect(previewed.meeting).toEqual({ kind: "scheduled", startsAt: "2026-11-24T10:00:00.000Z", timeZone: "Asia/Tokyo" });
  });

  it("starts a new recurring slot from the Household's new today, which is already Saturday", async () => {
    const { scheduling } = await movedToTokyoWhileInvitesCantGoOut();
    const fridays = { cadence: { kind: "every-n-weeks", interval: 1, weekday: "friday" }, time: "19:00" } as const;

    const saved = valueOf(await scheduling.setScheduleFor(alex, fridays));

    expect(saved.schedule.firstOn).toBe("2026-11-27");
    expect(saved.schedule.timeZone).toBe("Asia/Tokyo");
    expect(saved.schedule.upcoming[0]?.startsAt).toBe("2026-11-27T10:00:00.000Z");
  });

  it("refuses to move a Meeting to a time already past in the Household's new zone", async () => {
    const { scheduling } = await movedToTokyoWhileInvitesCantGoOut();
    const toFridayAfternoon = { kind: "move", date: "2026-11-20", time: "13:00" } as const;

    const moved = await scheduling.changeOccurrenceFor(alex, "2026-11-24", toFridayAfternoon);

    expect(moved).toEqual({ ok: false, error: "move-to-past" });
  });
});

describe("timeZoneFollower", () => {
  const inLondon: Household = { ...alexAndSam, timeZone: "Europe/London" };

  const movedToLondon = async () => {
    const test = setUp();
    await test.scheduling.setScheduleFor(alex, everyOtherTuesday);
    await test.scheduling.changeOccurrenceFor(alex, "2026-12-08", { kind: "move", date: "2026-12-09", time: "08:30" });
    await test.householdsRepository.setTimeZone(alexAndSam.id, inLondon.timeZone);
    await test.scheduling.timeZoneFollower.followTimeZone(inLondon, alex);
    return test;
  };

  it("keeps every Meeting at its wall-clock time in the Household's new zone", async () => {
    const { scheduling } = await movedToLondon();

    const schedule = valueOf(await scheduling.getScheduleFor(alex));

    expect(schedule.timeZone).toBe("Europe/London");
    expect(schedule.upcoming.slice(0, 2)).toEqual([
      expect.objectContaining({ date: "2026-11-24", time: "19:00", startsAt: "2026-11-24T19:00:00.000Z" }),
      expect.objectContaining({ date: "2026-12-09", time: "08:30", startsAt: "2026-12-09T08:30:00.000Z" }),
    ]);
  });

  it("moves the event in every calendar to the new zone, as an update to the same event", async () => {
    const { calendars } = await movedToLondon();

    for (const address of ["alex@example.com", "sam@example.com"]) {
      expect(calendars.calendarOf(address)).toEqual([
        expect.objectContaining({ sequence: 2, timeZone: "Europe/London" }),
      ]);
    }
  });

  it("sends nothing when the calendars already hold the Household's zone", async () => {
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);

    await scheduling.timeZoneFollower.followTimeZone(alexAndSam, alex);

    expect(calendars.calendarOf("sam@example.com")).toEqual([expect.objectContaining({ sequence: 0 })]);
  });

  it("counts the re-sent invite against the day's budget, and sends it on the next save once there's room", async () => {
    const { scheduling, calendars, clock, householdsRepository } = setUp();
    await spendTheDaysBudget(scheduling);
    await householdsRepository.setTimeZone(alexAndSam.id, inLondon.timeZone);

    await scheduling.timeZoneFollower.followTimeZone(inLondon, alex);

    expect(calendars.calendarOf("sam@example.com")).toEqual([
      expect.objectContaining({ timeZone: "America/New_York" }),
    ]);
    clock.set(new Date(now.getTime() + DAY_MS));
    await scheduling.timeZoneFollower.followTimeZone(inLondon, alex);
    expect(calendars.calendarOf("sam@example.com")).toEqual([expect.objectContaining({ timeZone: "Europe/London" })]);
  });

  const changedWhileInvitesCantGoOut = async () => {
    const test = setUp();
    await test.scheduling.setScheduleFor(alex, everyOtherTuesday);
    await test.householdsRepository.setTimeZone(alexAndSam.id, inLondon.timeZone);
    test.calendars.simulateOutage(true);
    for (let attempt = 0; attempt < CHANGES_IN_A_COUPLES_DAILY_BUDGET; attempt++) {
      await test.scheduling.timeZoneFollower.followTimeZone(inLondon, alex);
    }
    test.calendars.simulateOutage(false);
    await test.scheduling.timeZoneFollower.followTimeZone(inLondon, alex);
    test.clock.set(new Date(now.getTime() + DAY_MS));
    return test;
  };

  it("cancels the original series when the Household goes after a zone change that never went out", async () => {
    const { scheduling, calendars } = await changedWhileInvitesCantGoOut();
    expect(calendars.calendarOf("sam@example.com")).toEqual([expect.objectContaining({ timeZone: "America/New_York" })]);

    await scheduling.householdData.deleteHouseholdData(inLondon);

    await vi.waitFor(() => expect(calendars.calendarOf("sam@example.com")).toEqual([]));
  });

  it("sends the new zone with the next save that goes out, after a zone change that never went out", async () => {
    const { scheduling, calendars } = await changedWhileInvitesCantGoOut();

    const saved = valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday));

    expect(saved.invites).toBe("sent");
    expect(calendars.calendarOf("sam@example.com")).toEqual([expect.objectContaining({ timeZone: "Europe/London" })]);
  });

  it("does nothing for a Household with no schedule", async () => {
    const { scheduling, meetingSchedulesRepository } = setUp();

    await scheduling.timeZoneFollower.followTimeZone(inLondon, alex);

    expect(await meetingSchedulesRepository.find(alexAndSam.id)).toBeUndefined();
  });
});

describe("householdData", () => {
  it("takes the Meetings off every calendar holding the invite when the Household is deleted", async () => {
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);
    await scheduling.setScheduleFor(jordan, everyOtherTuesday);

    await scheduling.householdData.deleteHouseholdData(alexAndSam);

    await vi.waitFor(() => expect(calendars.calendarOf("sam@example.com")).toEqual([]));
    expect(calendars.calendarOf("alex@example.com")).toEqual([]);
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

describe("a cancel that breaks during deletion", () => {
  // Reads a console spy: the log line is the behaviour, and no state shows it.
  it("is logged by its error code only", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);
    calendars.simulateBreakage(Object.assign(new Error("connect to sam@example.com failed"), { code: "ECONNRESET" }));

    await scheduling.householdData.deleteHouseholdData(alexAndSam);

    await vi.waitFor(() => expect(logged).toHaveBeenCalled());
    expect(logged.mock.calls.flat().join(" ")).toBe("Calendar invite cancel not sent: ECONNRESET");
    logged.mockRestore();
  });
});

describe("the daily invite budget", () => {
  it("keeps changing the schedule but stops sending invites once the day's budget is spent", async () => {
    const { scheduling, calendars } = setUp();
    const saves = [];
    for (let i = 0; i <= CHANGES_IN_A_COUPLES_DAILY_BUDGET; i++) {
      saves.push(valueOf(await scheduling.setScheduleFor(alex, { ...everyOtherTuesday, time: `${10 + i}:00` })));
    }

    expect(saves.slice(0, -1).map(({ invites }) => invites)).toEqual(
      Array(CHANGES_IN_A_COUPLES_DAILY_BUDGET).fill("sent"),
    );
    expect(saves.at(-1)?.invites).toBe("over-budget");
    expect(saves.at(-1)?.schedule.time).toBe("20:00");
    expect(calendars.calendarOf("sam@example.com")[0]?.recurrence.rule.time).toBe("19:00");
  });

  it("sends again a day later", async () => {
    const { scheduling, clock } = setUp();
    await spendTheDaysBudget(scheduling);

    clock.set(new Date(now.getTime() + DAY_MS));

    expect(valueOf(await scheduling.setScheduleFor(alex, anotherChange)).invites).toBe("sent");
  });

  it("isn't spent by saving the same schedule again and again", async () => {
    const { scheduling, calendars, inviteSendLedger } = setUp();
    const recipientsLeftAfterOneRequestToTwo = 18;
    const reserving = (recipients: number) => ({
      send: { at: now, recipients },
      since: new Date(now.getTime() - DAY_MS),
      allows: (sendsSince: readonly { readonly recipients: number }[]) =>
        sendsSince.reduce((total, send) => total + send.recipients, 0) + recipients <= 20,
    });

    const saves = [];
    for (let save = 0; save < 30; save++) saves.push(valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday)));

    expect(saves.map(({ invites }) => invites)).toEqual(["sent", ...Array(29).fill("unchanged")]);
    expect(calendars.calendarOf("sam@example.com")).toMatchObject([{ sequence: 0 }]);
    expect(await inviteSendLedger.reserve(alex, reserving(recipientsLeftAfterOneRequestToTwo + 1))).toBe(false);
    expect(await inviteSendLedger.reserve(alex, reserving(recipientsLeftAfterOneRequestToTwo))).toBe(true);
  });

  it("holds for changes made at the same moment", async () => {
    const { scheduling } = setUp();

    const saves = await Promise.all(
      Array.from({ length: CHANGES_IN_A_COUPLES_DAILY_BUDGET + 5 }, () =>
        scheduling.setScheduleFor(alex, everyOtherTuesday),
      ),
    );

    expect(saves.filter((saved) => saved.ok && saved.value.invites === "sent")).toHaveLength(
      CHANGES_IN_A_COUPLES_DAILY_BUDGET,
    );
  });

  it("isn't reset by deleting the Household and setting it up again", async () => {
    const { scheduling, householdsRepository } = setUp();
    await spendTheDaysBudget(scheduling);

    await scheduling.householdData.deleteHouseholdData(alexAndSam);
    await householdsRepository.deleteHousehold(alexAndSam.id);
    await householdsRepository.create({ ...alexAndSam, id: HouseholdId.parse("5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b") });

    expect(valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday)).invites).toBe("over-budget");
  });

  it("counts the cancel a deletion sends, and sends none over budget", async () => {
    const { scheduling, calendars } = setUp();
    await spendTheDaysBudget(scheduling);

    await scheduling.householdData.deleteHouseholdData(alexAndSam);
    await new Promise((settled) => setImmediate(settled));

    expect(calendars.calendarOf("sam@example.com")).toHaveLength(1);
  });
});

describe("a save after invites that didn't go out", () => {
  const anHourLater = { ...everyOtherTuesday, time: "20:00" };

  it("sends the same schedule again once the sender is back, then has nothing more to send", async () => {
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);
    calendars.simulateOutage(true);
    const duringTheOutage = valueOf(await scheduling.setScheduleFor(alex, anHourLater));
    calendars.simulateOutage(false);

    const again = valueOf(await scheduling.setScheduleFor(alex, anHourLater));
    const onceMore = valueOf(await scheduling.setScheduleFor(alex, anHourLater));

    expect(duringTheOutage.invites).toBe("not-sent");
    expect(again.invites).toBe("sent");
    expect(calendars.calendarOf("sam@example.com")[0]?.recurrence.rule.time).toBe("20:00");
    expect(onceMore.invites).toBe("unchanged");
  });

  it("sends a skip again when skipping the same Meeting after an outage", async () => {
    const { scheduling, calendars } = setUp();
    await scheduling.setScheduleFor(alex, everyOtherTuesday);
    calendars.simulateOutage(true);
    const duringTheOutage = valueOf(await scheduling.changeOccurrenceFor(alex, "2026-12-08", { kind: "skip" }));
    calendars.simulateOutage(false);

    const again = valueOf(await scheduling.changeOccurrenceFor(alex, "2026-12-08", { kind: "skip" }));

    expect(duringTheOutage.invites).toBe("not-sent");
    expect(again.invites).toBe("sent");
    expect(calendars.calendarOf("sam@example.com")[0]?.recurrence.changes).toEqual([
      { occurrence: "2026-12-08", kind: "skipped" },
    ]);
  });

  it("stays over budget for the same schedule saved again that day, and sends it a day later", async () => {
    const { scheduling, calendars, clock } = setUp();
    await spendTheDaysBudget(scheduling);
    const overBudget = valueOf(await scheduling.setScheduleFor(alex, anotherChange));
    const againThatDay = valueOf(await scheduling.setScheduleFor(alex, anotherChange));

    clock.set(new Date(now.getTime() + DAY_MS));
    const aDayLater = valueOf(await scheduling.setScheduleFor(alex, anotherChange));

    expect(overBudget.invites).toBe("over-budget");
    expect(againThatDay.invites).toBe("over-budget");
    expect(aDayLater.invites).toBe("sent");
    expect(calendars.calendarOf("sam@example.com")[0]?.recurrence.rule.time).toBe("21:15");
  });

  it("tells a Household with no emails that no one gets invites, each time it saves the same schedule", async () => {
    const { scheduling } = setUp([alexAndSamWithoutEmails]);

    const first = valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday));
    const again = valueOf(await scheduling.setScheduleFor(alex, everyOtherTuesday));

    expect(first.invites).toBe("no-recipients");
    expect(again.invites).toBe("no-recipients");
  });
});

describe("a Household deleted while its schedule is changing", () => {
  it("takes back the invite that went out, and says the Household is gone", async () => {
    const { scheduling, calendars } = setUp(undefined, (fake, repository) => ({
      send: async (invite) => {
        const sent = await fake.send(invite);
        repository.householdDeleted(alexAndSam.id);
        return sent;
      },
    }));

    const saved = await scheduling.setScheduleFor(alex, everyOtherTuesday);

    expect(saved).toEqual({ ok: false, error: "household-not-set-up" });
    expect(calendars.calendarOf("alex@example.com")).toEqual([]);
    expect(calendars.calendarOf("sam@example.com")).toEqual([]);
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
