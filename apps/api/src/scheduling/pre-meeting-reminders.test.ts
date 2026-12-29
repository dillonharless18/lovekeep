import { type MeetingScheduleSetting } from "@lovekeep/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { DISPATCH_INTERVAL_MS, startDispatchingReminders } from "../reminders/dispatch-timer";
import { makeFakeRemindersRepository } from "../reminders/fake-reminders-repository";
import type { Identity } from "../sessions/core";
import { alexAndSam, alexId, jordanAndRiley, jordanId, samId } from "../testing/households";
import { remindersOnFakes } from "../testing/reminders";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";
import { makeTopics } from "../topics/shell";
import { makeFakeCalendarInviteSender } from "./fake-calendar-invite-sender";
import { makeFakeInviteSendLedger } from "./fake-invite-send-ledger";
import { makeFakeMeetingSchedulesRepository } from "./fake-meeting-schedules-repository";
import type { CalendarInviteSender } from "./ports";
import { makePreMeetingReminders } from "./pre-meeting-reminders";
import { makeScheduling } from "./shell";

const fridayNoonInNewYork = new Date("2026-11-20T17:00:00Z");
const [alexsMember, samsMember] = alexAndSam.members;
const alex = alexsMember.identity as Identity;
const sam: Identity = { provider: "apple", subject: "apple-sam" };
const withSamLinked: Household = {
  ...alexAndSam,
  members: [
    { ...alexsMember, email: "alex@example.com" },
    { ...samsMember, email: "sam@example.com", identity: sam },
  ],
};

const tuesdaysAtSeven: MeetingScheduleSetting = {
  cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
  time: "19:00",
};

const meetingSoon = { title: "Your Lovekeep meeting is soon", body: "It starts at 7:00 PM. Time to sit down together." };

const setUp = (
  sendingThrough: (
    calendars: ReturnType<typeof makeFakeCalendarInviteSender>,
    schedules: ReturnType<typeof makeFakeMeetingSchedulesRepository>,
    remindersRepository: ReturnType<typeof makeFakeRemindersRepository>,
  ) => CalendarInviteSender = (calendars) => calendars,
  findingHouseholds: (
    households: ReturnType<typeof makeFakeHouseholdsRepository>,
  ) => Pick<HouseholdsRepository, "findByIdentity" | "findById"> = (households) => households,
) => {
  const clock = makeFakeClock(fridayNoonInNewYork);
  const householdsRepository = makeFakeHouseholdsRepository([withSamLinked, jordanAndRiley]);
  const { reminders, remindersRepository, pushNotifier } = remindersOnFakes(clock);
  const meetingSchedulesRepository = makeFakeMeetingSchedulesRepository();
  const calendars = makeFakeCalendarInviteSender();
  const finding = findingHouseholds(householdsRepository);
  const preMeetingReminders = makePreMeetingReminders({
    householdsRepository: finding,
    meetingSchedulesRepository,
    reminders,
    clock,
  });
  const scheduling = makeScheduling({
    householdsRepository: finding,
    meetingSchedulesRepository,
    calendarInviteSender: sendingThrough(calendars, meetingSchedulesRepository, remindersRepository),
    inviteSendLedger: makeFakeInviteSendLedger(),
    preMeetingReminders,
    clock,
  });
  const topics = makeTopics({
    householdsRepository,
    topicsRepository: makeFakeTopicsRepository({ householdsRepository }),
    meetingsRepository: makeFakeMeetingsRepository(),
    idGenerator: makeFakeIdGenerator(),
    clock,
  });

  const dispatchAt = async (time: string) => {
    clock.set(new Date(time));
    await reminders.dispatchDue();
  };
  return {
    scheduling,
    preMeetingReminders,
    reminders,
    topics,
    clock,
    calendars,
    householdsRepository,
    remindersRepository,
    pushNotifier,
    dispatchAt,
  };
};

describe("the pre-meeting reminder", () => {
  it("reaches both Members half an hour before the next Meeting, and not before", async () => {
    const { scheduling, pushNotifier, dispatchAt } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);

    await dispatchAt("2026-11-24T23:29:00Z");
    expect(pushNotifier.inboxOf(samId)).toEqual([]);

    await dispatchAt("2026-11-24T23:30:00Z");
    expect(pushNotifier.inboxOf(alexId)).toEqual([meetingSoon]);
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("skips with a skipped Meeting, and comes before the one after", async () => {
    const { scheduling, pushNotifier, dispatchAt } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    await scheduling.changeOccurrenceFor(alex, "2026-11-24", { kind: "skip" });

    await dispatchAt("2026-11-24T23:30:00Z");
    expect(pushNotifier.inboxOf(samId)).toEqual([]);

    await dispatchAt("2026-12-01T23:30:00Z");
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("moves with a moved Meeting", async () => {
    const { scheduling, pushNotifier, dispatchAt } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    await scheduling.changeOccurrenceFor(alex, "2026-11-24", { kind: "move", date: "2026-11-23", time: "20:15" });

    await dispatchAt("2026-11-24T00:45:00Z");

    expect(pushNotifier.inboxOf(samId)).toEqual([
      { ...meetingSoon, body: "It starts at 8:15 PM. Time to sit down together." },
    ]);
  });

  it("follows a changed schedule, leaving no reminder for the old time", async () => {
    const { scheduling, pushNotifier, dispatchAt } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    await scheduling.setScheduleFor(alex, { cadence: { kind: "every-n-weeks", interval: 1, weekday: "wednesday" }, time: "08:00" });

    await dispatchAt("2026-11-24T23:30:00Z");
    expect(pushNotifier.inboxOf(samId)).toEqual([]);

    await dispatchAt("2026-11-25T12:30:00Z");
    expect(pushNotifier.inboxOf(samId)).toEqual([
      { ...meetingSoon, body: "It starts at 8:00 AM. Time to sit down together." },
    ]);
  });

  it("follows the Household to a new time zone, at the Meeting's local time there", async () => {
    const { scheduling, householdsRepository, pushNotifier, dispatchAt } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    const inLondon: Household = { ...withSamLinked, timeZone: "Europe/London" };
    await householdsRepository.setTimeZone(inLondon.id, inLondon.timeZone);

    await scheduling.timeZoneFollower.followTimeZone(inLondon, alex);
    await dispatchAt("2026-11-24T18:30:00Z");

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("still goes out when the schedule changes after its time has come but before it is sent", async () => {
    const { scheduling, clock, pushNotifier, dispatchAt } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);

    clock.set(new Date("2026-11-24T23:30:20Z"));
    await scheduling.changeOccurrenceFor(alex, "2026-12-01", { kind: "move", date: "2026-12-02", time: "19:00" });
    await dispatchAt("2026-11-24T23:30:30Z");

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("is sent once when a dispatch runs while a schedule write is sending its invites", async () => {
    let duringTheSend: (() => Promise<void>) | undefined;
    const { scheduling, reminders, clock, pushNotifier, dispatchAt } = setUp((calendars) => ({
      send: async (invite) => {
        await duringTheSend?.();
        return calendars.send(invite);
      },
    }));
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    clock.set(new Date("2026-11-24T23:29:58Z"));
    duringTheSend = async () => {
      duringTheSend = undefined;
      clock.set(new Date("2026-11-24T23:30:05Z"));
      await reminders.dispatchDue();
    };

    await scheduling.changeOccurrenceFor(alex, "2026-12-08", { kind: "skip" });
    await dispatchAt("2026-11-24T23:31:00Z");

    expect(pushNotifier.inboxOf(alexId)).toEqual([meetingSoon]);
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("still goes out for a Meeting skipped after its reminder's time and before it is sent", async () => {
    const { scheduling, clock, pushNotifier, dispatchAt } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);

    clock.set(new Date("2026-11-24T23:30:20Z"));
    await scheduling.changeOccurrenceFor(alex, "2026-11-24", { kind: "skip" });
    await dispatchAt("2026-11-24T23:30:30Z");

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("still goes out at the old time for a Meeting moved after its reminder's time and before it is sent", async () => {
    const { scheduling, clock, pushNotifier, dispatchAt } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);

    clock.set(new Date("2026-11-24T23:30:20Z"));
    await scheduling.changeOccurrenceFor(alex, "2026-11-24", { kind: "move", date: "2026-11-24", time: "21:00" });
    await dispatchAt("2026-11-24T23:30:30Z");

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("never carries a Topic, private or not", async () => {
    const { scheduling, topics, remindersRepository } = setUp();
    await topics.addTopicFor(sam, { text: "Alex's birthday surprise", private: true });
    await topics.addTopicFor(alex, { text: "Daycare costs", private: false });

    await scheduling.setScheduleFor(sam, tuesdaysAtSeven);

    const held = JSON.stringify(await remindersRepository.allFor(alexAndSam.id));
    expect(held).toContain(meetingSoon.title);
    expect(held).not.toContain("birthday surprise");
    expect(held).not.toContain("Daycare");
  });

  it("says the Household is gone, and takes back the invite, when it goes between saving the schedule and its reminder", async () => {
    const { scheduling, calendars, remindersRepository } = setUp((fake, _schedules, reminders) => ({
      send: async (invite) => {
        const sent = await fake.send(invite);
        if (invite.method === "request") reminders.householdDeleted(alexAndSam.id);
        return sent;
      },
    }));

    const saved = await scheduling.setScheduleFor(alex, tuesdaysAtSeven);

    expect(saved).toEqual({ ok: false, error: "household-not-set-up" });
    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
    expect(calendars.calendarOf("sam@example.com")).toEqual([]);
  });

  it("isn't kept for a Household deleted while its schedule is changing", async () => {
    const { scheduling, remindersRepository } = setUp((calendars, schedules) => ({
      send: async (invite) => {
        const sent = await calendars.send(invite);
        schedules.householdDeleted(alexAndSam.id);
        return sent;
      },
    }));

    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);

    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
  });
});

const jordan = jordanAndRiley.members[0].identity as Identity;

describe("remindBeforeNextMeetings", () => {
  it("reminds before each Meeting, week after week", async () => {
    const { scheduling, preMeetingReminders, pushNotifier, dispatchAt } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    await dispatchAt("2026-11-24T23:30:00Z");

    await preMeetingReminders.remindBeforeNextMeetings();
    await dispatchAt("2026-12-01T23:30:00Z");

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon, meetingSoon]);
  });

  it("writes nothing for a Household already holding its reminder", async () => {
    const { scheduling, preMeetingReminders, remindersRepository } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    const before = await remindersRepository.allFor(alexAndSam.id);

    await preMeetingReminders.remindBeforeNextMeetings();

    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual(before);
  });

  it("still reminds the other Households when one can't be read, and logs only its id and the error's name", async () => {
    const { scheduling, preMeetingReminders, remindersRepository, dispatchAt } = setUp(undefined, (households) => ({
      ...households,
      findById: async (householdId) => {
        if (householdId === alexAndSam.id) throw new RangeError("Invalid time zone: Mars/Olympus_Mons");
        return households.findById(householdId);
      },
    }));
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    await scheduling.setScheduleFor(jordan, tuesdaysAtSeven);
    await dispatchAt("2026-11-24T23:30:00Z");
    // Spy: the log line is the only trace a skipped Household leaves.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await preMeetingReminders.remindBeforeNextMeetings();

    expect(await remindersRepository.allFor(jordanAndRiley.id)).toHaveLength(1);
    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
    expect(logged.mock.calls).toEqual([[`Pre-meeting reminder not scheduled: household ${alexAndSam.id}, RangeError`]]);
    logged.mockRestore();
  });

  it("plans from the schedule as it is when it gets to the Household, not as the pass first read it", async () => {
    let beforeThePlan: (() => Promise<unknown>) | undefined;
    const { scheduling, preMeetingReminders, pushNotifier, dispatchAt } = setUp(undefined, (households) => ({
      ...households,
      findById: async (householdId) => {
        const write = beforeThePlan;
        beforeThePlan = undefined;
        await write?.();
        return households.findById(householdId);
      },
    }));
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    await dispatchAt("2026-11-24T23:30:00Z");
    beforeThePlan = () => scheduling.changeOccurrenceFor(alex, "2026-12-01", { kind: "skip" });

    await preMeetingReminders.remindBeforeNextMeetings();
    await dispatchAt("2026-12-01T23:30:00Z");
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);

    await dispatchAt("2026-12-08T23:30:00Z");
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon, meetingSoon]);
  });

  it("passes over a schedule whose Household is gone", async () => {
    const { scheduling, preMeetingReminders, householdsRepository, remindersRepository } = setUp();
    await scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    await remindersRepository.deleteFor(alexAndSam.id);
    await householdsRepository.deleteHousehold(alexAndSam.id);
    // Spy: the log line is the only trace a skipped Household leaves.
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});

    await preMeetingReminders.remindBeforeNextMeetings();

    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
    expect(logged.mock.calls).toEqual([
      [`Pre-meeting reminder not scheduled: household ${alexAndSam.id} not found or not set up`],
    ]);
    logged.mockRestore();
  });
});

describe("the dispatch timer as main.ts wires it", () => {
  // Spies: the timer reports each dispatch in the log, which stays out of the test output.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const roundAt = async (clock: ReturnType<typeof makeFakeClock>, time: string) => {
    clock.set(new Date(time));
    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);
  };

  const startTimer = (test: ReturnType<typeof setUp>) =>
    startDispatchingReminders(test.reminders, {
      scheduleBeforeEachDispatch: [
        { name: "remindBeforeNextMeetings", run: test.preMeetingReminders.remindBeforeNextMeetings },
      ],
    });

  it("sends a reminder in the first round after its time, then schedules the next Meeting's", async () => {
    const test = setUp();
    await test.scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    const stop = startTimer(test);

    await roundAt(test.clock, "2026-11-24T23:30:30Z");
    expect(test.pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);

    await roundAt(test.clock, "2026-11-24T23:31:30Z");
    await roundAt(test.clock, "2026-12-01T23:30:30Z");
    expect(test.pushNotifier.inboxOf(samId)).toEqual([meetingSoon, meetingSoon]);
    expect(test.pushNotifier.inboxOf(alexId)).toEqual([meetingSoon, meetingSoon]);
    await stop();
  });

  it("sends a reminder overdue after a restart while it is still inside the lateness limit", async () => {
    const test = setUp();
    await test.scheduling.setScheduleFor(alex, tuesdaysAtSeven);
    await test.scheduling.setScheduleFor(jordan, tuesdaysAtSeven);
    const fifteenMinutesLateAndBeforeTheMeeting = "2026-11-24T23:45:00Z";

    const stop = startTimer(test);
    await roundAt(test.clock, fifteenMinutesLateAndBeforeTheMeeting);

    expect(test.pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    expect(test.pushNotifier.inboxOf(jordanId)).toEqual([meetingSoon]);
    await stop();
  });
});
