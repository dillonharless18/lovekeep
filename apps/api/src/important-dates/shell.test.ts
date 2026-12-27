import { ImportantDateId, MAX_IMPORTANT_DATES, type NewImportantDate, type TimeZone } from "@lovekeep/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakePushNotifier } from "../reminders/fake-push-notifier";
import { makeFakeRemindersRepository } from "../reminders/fake-reminders-repository";
import { DISPATCH_INTERVAL_MS, startDispatchingReminders } from "../reminders/dispatch-timer";
import { makeReminders } from "../reminders/shell";
import {
  alexAndSam as alexAndUnlinkedSam,
  alexId,
  jordanAndRiley,
  jordanId,
  samId,
} from "../testing/households";
import { makeFakeImportantDatesRepository } from "./fake-important-dates-repository";
import { importantDateReminderKeyPrefix } from "./core";
import { makeImportantDates } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;
const sam = { provider: "apple", subject: "apple-sam" } as const;
const jordan = { provider: "apple", subject: "apple-jordan" } as const;
const stranger = { provider: "apple", subject: "apple-stranger" } as const;

const alexAndSam: Household = {
  ...alexAndUnlinkedSam,
  members: [
    { id: alexId, name: "Alex", identity: alex },
    { id: samId, name: "Sam", identity: sam },
  ],
};

const now = new Date("2026-11-20T09:30:00.000Z");

const momsBirthday = { kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 } as const;
const wedding = { kind: "anniversary", title: "Wedding", month: 6, day: 12, leadTimeDays: 14, year: 2019 } as const;
const missingId = ImportantDateId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");

const twoWeeksBeforeMomsBirthday = new Date("2027-02-17T14:00:00.000Z");
const onMomsBirthday = new Date("2027-03-03T14:00:00.000Z");
const momsBirthdayComingUp = { title: "Mom", body: "Birthday in 2 weeks, on Wednesday, March 3." };
const momsBirthdayToday = { title: "Mom", body: "Birthday today." };

const makeTestImportantDates = (
  findingHouseholds: (
    households: ReturnType<typeof makeFakeHouseholdsRepository>,
  ) => Pick<HouseholdsRepository, "findByIdentity" | "findById"> = (households) => households,
) => {
  const clock = makeFakeClock(now);
  const idGenerator = makeFakeIdGenerator();
  const importantDatesRepository = makeFakeImportantDatesRepository();
  const households = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const remindersRepository = makeFakeRemindersRepository();
  const pushNotifier = makeFakePushNotifier({ clock });
  const reminders = makeReminders({ remindersRepository, pushNotifier, idGenerator, clock });
  const importantDates = makeImportantDates({
    households: findingHouseholds(households),
    importantDatesRepository,
    reminders,
    idGenerator,
    clock,
  });

  const dispatchAt = async (time: Date) => {
    clock.set(time);
    await reminders.dispatchDue();
  };

  const pendingRemindersOf = async (household: Household) =>
    (await remindersRepository.allFor(household.id)).map(({ dueAt, notification }) => ({
      dueAt: dueAt.toISOString(),
      body: notification.body,
    }));

  const add = async (
    identity: typeof alex | typeof sam | typeof jordan,
    date: NewImportantDate = momsBirthday,
  ) => {
    const added = await importantDates.addImportantDateFor(identity, date);
    if (!added.ok) throw new Error(added.error);
    return added.value;
  };

  const moveTo = async (timeZone: TimeZone) => {
    await households.setTimeZone(alexAndSam.id, timeZone);
    const household = await households.findByIdentity(alex);
    if (!household) throw new Error("Alex's Household is gone");
    await importantDates.timeZoneFollower.followTimeZone(household);
  };

  const titlesFor = async (identity: typeof alex | typeof sam | typeof jordan) => {
    const listed = await importantDates.listImportantDatesFor(identity);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.importantDates.map(({ title }) => title);
  };

  return {
    importantDates,
    reminders,
    clock,
    households,
    importantDatesRepository,
    remindersRepository,
    pushNotifier,
    add,
    moveTo,
    titlesFor,
    dispatchAt,
    pendingRemindersOf,
  };
};

describe("ImportantDates", () => {
  it("adds dates the whole Household shares", async () => {
    const { importantDates, add, titlesFor } = makeTestImportantDates();

    const added = await importantDates.addImportantDateFor(alex, momsBirthday);
    await add(sam, wedding);

    expect(added).toEqual({ ok: true, value: { id: expect.any(String), ...momsBirthday } });
    expect(await titlesFor(alex)).toEqual(["Mom", "Wedding"]);
    expect(await titlesFor(sam)).toEqual(["Mom", "Wedding"]);
  });

  it("edits a date any Member of the Household added", async () => {
    const { importantDates, add, titlesFor } = makeTestImportantDates();
    const added = await add(alex, wedding);

    const edited = await importantDates.editImportantDateFor(sam, added.id, {
      ...wedding,
      title: "Our wedding",
    });

    expect(edited).toEqual({ ok: true, value: { ...added, title: "Our wedding" } });
    expect(await titlesFor(alex)).toEqual(["Our wedding"]);
  });

  it("removes a date", async () => {
    const { importantDates, add, titlesFor } = makeTestImportantDates();
    const mom = await add(alex);
    await add(alex, wedding);

    expect(await importantDates.removeImportantDateFor(sam, mom.id)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await titlesFor(alex)).toEqual(["Wedding"]);
  });

  it("never edits or removes another Household's date", async () => {
    const { importantDates, add, titlesFor } = makeTestImportantDates();
    const jordans = await add(jordan);

    expect(await importantDates.editImportantDateFor(alex, jordans.id, wedding)).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
    expect(await importantDates.removeImportantDateFor(alex, jordans.id)).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
    expect(await titlesFor(jordan)).toEqual(["Mom"]);
  });

  it("reports a date that isn't there", async () => {
    const { importantDates } = makeTestImportantDates();

    expect(await importantDates.removeImportantDateFor(alex, missingId)).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
  });

  it("refuses a date past the Household's limit", async () => {
    const { importantDates, add, importantDatesRepository } = makeTestImportantDates();
    for (let i = 0; i < MAX_IMPORTANT_DATES; i++) await add(alex);

    expect(await importantDates.addImportantDateFor(sam, wedding)).toEqual({
      ok: false,
      error: "too-many-important-dates",
    });
    expect(await importantDatesRepository.importantDatesOf(alexAndSam.id)).toHaveLength(
      MAX_IMPORTANT_DATES,
    );
  });

  it("answers household-not-set-up for someone without a Household", async () => {
    const { importantDates } = makeTestImportantDates();

    expect(await importantDates.listImportantDatesFor(stranger)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(await importantDates.addImportantDateFor(stranger, momsBirthday)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(await importantDates.editImportantDateFor(stranger, missingId, momsBirthday)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(await importantDates.removeImportantDateFor(stranger, missingId)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });
});

describe("ImportantDate reminders", () => {
  it("reminds every Member its lead time before the date, and again on the day", async () => {
    const { add, dispatchAt, pushNotifier } = makeTestImportantDates();
    await add(alex, momsBirthday);

    await dispatchAt(twoWeeksBeforeMomsBirthday);
    expect(pushNotifier.inboxOf(alexId)).toEqual([momsBirthdayComingUp]);
    expect(pushNotifier.inboxOf(samId)).toEqual([momsBirthdayComingUp]);

    await dispatchAt(onMomsBirthday);
    expect(pushNotifier.inboxOf(alexId)).toEqual([momsBirthdayComingUp, momsBirthdayToday]);
    expect(pushNotifier.inboxOf(samId)).toEqual([momsBirthdayComingUp, momsBirthdayToday]);
  });

  it("keeps the next two years' reminders waiting", async () => {
    const { add, pendingRemindersOf } = makeTestImportantDates();
    await add(alex, momsBirthday);

    expect((await pendingRemindersOf(alexAndSam)).map(({ dueAt }) => dueAt)).toEqual([
      "2027-02-17T14:00:00.000Z",
      "2027-03-03T14:00:00.000Z",
      "2028-02-18T14:00:00.000Z",
      "2028-03-03T14:00:00.000Z",
    ]);
  });

  it("moves the reminders with an edited date, and drops the old ones", async () => {
    const { importantDates, add, dispatchAt, pushNotifier, pendingRemindersOf } = makeTestImportantDates();
    const mom = await add(alex, momsBirthday);

    await importantDates.editImportantDateFor(sam, mom.id, { ...momsBirthday, month: 4, leadTimeDays: 7 });
    await dispatchAt(twoWeeksBeforeMomsBirthday);

    expect(pushNotifier.inboxOf(alexId)).toEqual([]);
    expect((await pendingRemindersOf(alexAndSam)).map(({ dueAt }) => dueAt)).toEqual([
      "2027-03-27T13:00:00.000Z",
      "2027-04-03T13:00:00.000Z",
      "2028-03-27T13:00:00.000Z",
      "2028-04-03T13:00:00.000Z",
    ]);
  });

  it("cancels a removed date's reminders", async () => {
    const { importantDates, add, pendingRemindersOf } = makeTestImportantDates();
    const mom = await add(alex, momsBirthday);
    await add(alex, wedding);

    await importantDates.removeImportantDateFor(sam, mom.id);

    expect((await pendingRemindersOf(alexAndSam)).map(({ body }) => body)).toEqual([
      "Anniversary in 2 weeks, on Saturday, June 12.",
      "Anniversary today.",
      "Anniversary in 2 weeks, on Monday, June 12.",
      "Anniversary today.",
    ]);
  });

  it("schedules nothing for a date the Household couldn't keep", async () => {
    const { importantDates, add, pendingRemindersOf } = makeTestImportantDates();
    for (let i = 0; i < MAX_IMPORTANT_DATES; i++) await add(alex, wedding);

    await importantDates.addImportantDateFor(alex, momsBirthday);

    expect((await pendingRemindersOf(alexAndSam)).filter(({ body }) => body.startsWith("Birthday"))).toEqual([]);
  });

  it("keeps reminding at 9:00 wherever the Household moves", async () => {
    const { add, moveTo, pendingRemindersOf } = makeTestImportantDates();
    await add(alex, momsBirthday);

    await moveTo("Europe/Berlin");

    expect((await pendingRemindersOf(alexAndSam)).map(({ dueAt }) => dueAt)).toEqual([
      "2027-02-17T08:00:00.000Z",
      "2027-03-03T08:00:00.000Z",
      "2028-02-18T08:00:00.000Z",
      "2028-03-03T08:00:00.000Z",
    ]);
  });

  it("sends a day-of reminder once, however often the Household flips its zone after", async () => {
    const { add, moveTo, dispatchAt, pushNotifier } = makeTestImportantDates();
    await add(alex, momsBirthday);
    await dispatchAt(onMomsBirthday);

    for (const timeZone of ["Pacific/Auckland", "Pacific/Honolulu", "Pacific/Auckland"]) {
      await moveTo(timeZone);
      await dispatchAt(new Date("2027-03-03T19:00:00.000Z"));
    }

    expect(pushNotifier.inboxOf(alexId).filter((each) => each.body === momsBirthdayToday.body)).toEqual([momsBirthdayToday]);
  });

  it("finishes a follow that failed when the same zone is set again", async () => {
    const { add, moveTo, remindersRepository, pendingRemindersOf } = makeTestImportantDates();
    await add(alex, momsBirthday);
    remindersRepository.nextSaveWaitsFor(Promise.reject(new Error("database went away")));

    await expect(moveTo("Europe/Berlin")).rejects.toThrow();
    await moveTo("Europe/Berlin");

    expect((await pendingRemindersOf(alexAndSam)).map(({ dueAt }) => dueAt)).toEqual([
      "2027-02-17T08:00:00.000Z",
      "2027-03-03T08:00:00.000Z",
      "2028-02-18T08:00:00.000Z",
      "2028-03-03T08:00:00.000Z",
    ]);
  });

  it("reschedules a date edited while the zone was being followed from what was stored", async () => {
    const { importantDates, add, moveTo, remindersRepository, pendingRemindersOf } = makeTestImportantDates();
    const mom = await add(alex, momsBirthday);
    let letTheFollowSave = () => {};
    remindersRepository.nextSaveWaitsFor(new Promise<void>((resolve) => (letTheFollowSave = resolve)));

    const following = moveTo("Europe/Berlin");
    const editing = importantDates.editImportantDateFor(sam, mom.id, { ...momsBirthday, month: 4 });
    letTheFollowSave();
    await Promise.all([following, editing]);

    expect((await pendingRemindersOf(alexAndSam)).map(({ dueAt }) => dueAt)).toEqual([
      "2027-03-20T08:00:00.000Z",
      "2027-04-03T07:00:00.000Z",
      "2028-03-20T08:00:00.000Z",
      "2028-04-03T07:00:00.000Z",
    ]);
  });

  describe("a sent reminder", () => {
    it("isn't sent again by an edit between zone flips", async () => {
      const { importantDates, add, moveTo, dispatchAt, pushNotifier } = makeTestImportantDates();
      const mom = await add(alex, momsBirthday);
      await moveTo("Pacific/Auckland");
      await dispatchAt(new Date("2027-03-02T21:00:00.000Z"));

      for (let round = 0; round < 5; round++) {
        await moveTo("Pacific/Honolulu");
        await importantDates.editImportantDateFor(sam, mom.id, momsBirthday);
        await moveTo("Pacific/Auckland");
        await dispatchAt(new Date("2027-03-02T21:00:00.000Z"));
      }

      expect(pushNotifier.inboxOf(alexId).filter(({ body }) => body === momsBirthdayToday.body)).toHaveLength(1);
    });

    it("isn't sent again by a follow whose save comes after a dispatch took it", async () => {
      const { remindersRepository, add, moveTo, dispatchAt, pushNotifier } = makeTestImportantDates();
      await add(alex, momsBirthday);
      await moveTo("Pacific/Auckland");
      await dispatchAt(new Date("2027-02-20T00:00:00.000Z"));
      let letTheFollowSave = () => {};
      remindersRepository.nextSaveWaitsFor(new Promise<void>((resolve) => (letTheFollowSave = resolve)));

      const following = moveTo("Pacific/Honolulu");
      await new Promise((resolve) => setTimeout(resolve, 10));
      await dispatchAt(new Date("2027-03-02T20:30:00.000Z"));
      letTheFollowSave();
      await following;
      await dispatchAt(new Date("2027-03-03T19:30:00.000Z"));

      expect(pushNotifier.inboxOf(alexId).filter(({ body }) => body === momsBirthdayToday.body)).toHaveLength(1);
    });

    it("isn't sent again by an edit after a move west", async () => {
      const { importantDates, add, moveTo, dispatchAt, pushNotifier } = makeTestImportantDates();
      const mom = await add(alex, momsBirthday);
      await dispatchAt(onMomsBirthday);

      await moveTo("Pacific/Honolulu");
      await importantDates.editImportantDateFor(sam, mom.id, { ...momsBirthday, title: "Mom" });
      await dispatchAt(new Date("2027-03-03T19:30:00.000Z"));

      expect(pushNotifier.inboxOf(alexId).filter(({ body }) => body === momsBirthdayToday.body)).toHaveLength(1);
    });
  });

  it("leaves nothing under a removed date's prefix, not even a reminder already sent", async () => {
    const { importantDates, add, dispatchAt, remindersRepository } = makeTestImportantDates();
    const mom = await add(alex, momsBirthday);
    await dispatchAt(twoWeeksBeforeMomsBirthday);

    await importantDates.removeImportantDateFor(sam, mom.id);

    expect(remindersRepository.keysHeldStartingWith(alexAndSam.id, importantDateReminderKeyPrefix(mom.id))).toEqual([]);
  });

  it("leaves no reminders for a date removed while an edit was scheduling them", async () => {
    const { importantDates, add, remindersRepository, pendingRemindersOf } = makeTestImportantDates();
    const mom = await add(alex, momsBirthday);
    let letTheEditSave = () => {};
    remindersRepository.nextSaveWaitsFor(new Promise<void>((resolve) => (letTheEditSave = resolve)));

    const editing = importantDates.editImportantDateFor(alex, mom.id, { ...momsBirthday, month: 4 });
    await importantDates.removeImportantDateFor(sam, mom.id);
    letTheEditSave();
    await editing;

    expect(await pendingRemindersOf(alexAndSam)).toEqual([]);
  });

  it("never reminds another Household of a date", async () => {
    const { add, dispatchAt, pushNotifier } = makeTestImportantDates();
    await add(jordan, momsBirthday);

    await dispatchAt(twoWeeksBeforeMomsBirthday);

    expect(pushNotifier.inboxOf(alexId)).toEqual([]);
    expect(pushNotifier.inboxOf(jordanId)).toEqual([momsBirthdayComingUp]);
  });
});

describe("topUpReminders", () => {
  const threeYearsOn = new Date("2029-11-20T09:30:00.000Z");
  const anHourLater = new Date("2029-11-20T10:30:00.000Z");
  const aDayLater = new Date("2029-11-21T09:30:00.000Z");
  const dueTimesOf = async (pending: Promise<readonly { readonly dueAt: string }[]>) =>
    (await pending).map(({ dueAt }) => dueAt);

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps a date added three years ago reminded for its next two occurrences", async () => {
    const { importantDates, add, dispatchAt, pendingRemindersOf } = makeTestImportantDates();
    await add(alex, momsBirthday);
    await dispatchAt(threeYearsOn);

    await importantDates.topUpReminders();

    expect(await pendingRemindersOf(alexAndSam)).toEqual([
      { dueAt: "2030-02-17T14:00:00.000Z", body: "Birthday in 2 weeks, on Sunday, March 3." },
      { dueAt: "2030-03-03T14:00:00.000Z", body: momsBirthdayToday.body },
      { dueAt: "2031-02-17T14:00:00.000Z", body: "Birthday in 2 weeks, on Monday, March 3." },
      { dueAt: "2031-03-03T14:00:00.000Z", body: momsBirthdayToday.body },
    ]);
  });

  it("sends each reminder once, however often it runs", async () => {
    const { importantDates, add, clock, dispatchAt, pushNotifier } = makeTestImportantDates();
    await add(alex, momsBirthday);

    for (const day of ["2027-02-16", "2027-02-17", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05"]) {
      for (const time of ["13:00", "14:00", "15:00"]) {
        clock.set(new Date(`${day}T${time}:00.000Z`));
        await importantDates.topUpReminders();
        await dispatchAt(new Date(`${day}T${time}:30.000Z`));
      }
    }

    expect(pushNotifier.inboxOf(samId)).toEqual([momsBirthdayComingUp, momsBirthdayToday]);
  });

  it("sweeps at most once a day", async () => {
    const { importantDates, importantDatesRepository, clock, pendingRemindersOf } = makeTestImportantDates();
    clock.set(threeYearsOn);
    await importantDates.topUpReminders();
    await importantDatesRepository.add(alexAndSam.id, {
      importantDate: { ...momsBirthday, id: missingId, addedAt: threeYearsOn },
      householdHoldsAtMost: MAX_IMPORTANT_DATES,
    });

    clock.set(anHourLater);
    await importantDates.topUpReminders();
    expect(await pendingRemindersOf(alexAndSam)).toEqual([]);

    clock.set(aDayLater);
    await importantDates.topUpReminders();
    expect(await pendingRemindersOf(alexAndSam)).toHaveLength(4);
  });

  it("moves reminders left at another zone's 9:00 to the Household's own", async () => {
    const { importantDates, households, add, clock, pendingRemindersOf } = makeTestImportantDates();
    await add(alex, momsBirthday);
    await households.setTimeZone(alexAndSam.id, "Europe/Berlin");

    clock.set(new Date("2026-11-20T10:30:00.000Z"));
    await importantDates.topUpReminders();

    expect(await dueTimesOf(pendingRemindersOf(alexAndSam))).toEqual([
      "2027-02-17T08:00:00.000Z",
      "2027-03-03T08:00:00.000Z",
      "2028-02-18T08:00:00.000Z",
      "2028-03-03T08:00:00.000Z",
    ]);
  });

  it("still tops up the other Households when one can't be read, and logs only its id and the error's name", async () => {
    const { importantDates, add, dispatchAt, pendingRemindersOf } = makeTestImportantDates((households) => ({
      ...households,
      findById: async (householdId) => {
        if (householdId === alexAndSam.id) throw new RangeError("Invalid time zone: Mars/Olympus_Mons");
        return households.findById(householdId);
      },
    }));
    await add(alex, momsBirthday);
    await add(jordan, momsBirthday);
    await dispatchAt(threeYearsOn);
    // Spy: the log line is the only trace a skipped Household leaves.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await importantDates.topUpReminders();

    expect(await pendingRemindersOf(alexAndSam)).toEqual([]);
    expect(await pendingRemindersOf(jordanAndRiley)).toHaveLength(4);
    expect(logged.mock.calls).toEqual([
      [`ImportantDate reminders not topped up: household ${alexAndSam.id}, RangeError`],
    ]);
  });

  it("passes over a Household that is gone", async () => {
    const { importantDates, households, add, remindersRepository, dispatchAt, pendingRemindersOf } =
      makeTestImportantDates();
    await add(alex, momsBirthday);
    await add(jordan, momsBirthday);
    await dispatchAt(threeYearsOn);
    await remindersRepository.deleteFor(alexAndSam.id);
    await households.deleteHousehold(alexAndSam.id);
    // Spy: the log line is the only trace a skipped Household leaves.
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});

    await importantDates.topUpReminders();

    expect(await pendingRemindersOf(alexAndSam)).toEqual([]);
    expect(await pendingRemindersOf(jordanAndRiley)).toHaveLength(4);
    expect(logged.mock.calls).toEqual([
      [`ImportantDate reminders not topped up: household ${alexAndSam.id} not found or not set up`],
    ]);
  });

  it("runs from the dispatch timer, so a date nobody edits is reminded year after year", async () => {
    vi.useFakeTimers();
    // Spy: the timer reports each dispatch in the log, which stays out of the test output.
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { importantDates, reminders, add, clock, pushNotifier } = makeTestImportantDates();
    await add(alex, momsBirthday);
    const stop = startDispatchingReminders(reminders, {
      scheduleBeforeEachDispatch: [{ name: "topUpReminders", run: importantDates.topUpReminders }],
    });

    for (const year of [2027, 2028, 2029, 2030]) {
      clock.set(new Date(`${year}-03-03T14:00:30.000Z`));
      await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);
    }
    await stop();

    expect(pushNotifier.inboxOf(samId).filter(({ body }) => body === momsBirthdayToday.body)).toHaveLength(4);
  });

  it("reschedules a date edited during the sweep from what was stored", async () => {
    const { importantDates, add, remindersRepository, dispatchAt, pendingRemindersOf } = makeTestImportantDates();
    const mom = await add(alex, momsBirthday);
    await dispatchAt(threeYearsOn);
    let letTheSweepSave = () => {};
    remindersRepository.nextSaveWaitsFor(new Promise<void>((resolve) => (letTheSweepSave = resolve)));

    const sweeping = importantDates.topUpReminders();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await importantDates.editImportantDateFor(sam, mom.id, { ...momsBirthday, month: 4 });
    letTheSweepSave();
    await sweeping;

    expect(await dueTimesOf(pendingRemindersOf(alexAndSam))).toEqual([
      "2030-03-20T13:00:00.000Z",
      "2030-04-03T13:00:00.000Z",
      "2031-03-20T13:00:00.000Z",
      "2031-04-03T13:00:00.000Z",
    ]);
  });

  it("leaves no reminders for a date removed during the sweep", async () => {
    const { importantDates, add, remindersRepository, dispatchAt, pendingRemindersOf } = makeTestImportantDates();
    const mom = await add(alex, momsBirthday);
    await dispatchAt(threeYearsOn);
    let letTheSweepSave = () => {};
    remindersRepository.nextSaveWaitsFor(new Promise<void>((resolve) => (letTheSweepSave = resolve)));

    const sweeping = importantDates.topUpReminders();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await importantDates.removeImportantDateFor(sam, mom.id);
    letTheSweepSave();
    await sweeping;

    expect(await pendingRemindersOf(alexAndSam)).toEqual([]);
  });

  it("still reschedules a date edited during the sweep when a later save fails", async () => {
    const { importantDates, add, remindersRepository, dispatchAt, pendingRemindersOf } = makeTestImportantDates();
    const mom = await add(alex, momsBirthday);
    await dispatchAt(threeYearsOn);
    let letTheSweepSave = () => {};
    remindersRepository.nextSaveWaitsFor(new Promise<void>((resolve) => (letTheSweepSave = resolve)));
    // Spy: the log line is the only trace the failed save leaves.
    vi.spyOn(console, "error").mockImplementation(() => {});

    const sweeping = importantDates.topUpReminders();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await importantDates.editImportantDateFor(sam, mom.id, { ...momsBirthday, month: 4 });
    remindersRepository.nextSaveWaitsFor(Promise.reject(new Error("database went away")));
    letTheSweepSave();
    await sweeping;

    expect(await dueTimesOf(pendingRemindersOf(alexAndSam))).toEqual([
      "2030-03-20T13:00:00.000Z",
      "2030-04-03T13:00:00.000Z",
      "2031-03-20T13:00:00.000Z",
      "2031-04-03T13:00:00.000Z",
    ]);
  });

  it("follows a zone set during the sweep", async () => {
    const { importantDates, households, add, remindersRepository, dispatchAt, pendingRemindersOf } =
      makeTestImportantDates();
    await add(alex, momsBirthday);
    await dispatchAt(threeYearsOn);
    let letTheSweepSave = () => {};
    remindersRepository.nextSaveWaitsFor(new Promise<void>((resolve) => (letTheSweepSave = resolve)));

    const sweeping = importantDates.topUpReminders();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await households.setTimeZone(alexAndSam.id, "Europe/Berlin");
    letTheSweepSave();
    await sweeping;

    expect(await dueTimesOf(pendingRemindersOf(alexAndSam))).toEqual([
      "2030-02-17T08:00:00.000Z",
      "2030-03-03T08:00:00.000Z",
      "2031-02-17T08:00:00.000Z",
      "2031-03-03T08:00:00.000Z",
    ]);
  });

  it("stops between Households once the timer is stopping", async () => {
    const stopping = new AbortController();
    const { importantDates, add, dispatchAt, pendingRemindersOf } = makeTestImportantDates((households) => ({
      ...households,
      findById: async (householdId) => {
        stopping.abort();
        return households.findById(householdId);
      },
    }));
    await add(alex, momsBirthday);
    await add(jordan, momsBirthday);
    await dispatchAt(threeYearsOn);

    await importantDates.topUpReminders(stopping.signal);

    expect(await pendingRemindersOf(alexAndSam)).toHaveLength(4);
    expect(await pendingRemindersOf(jordanAndRiley)).toEqual([]);
  });

  describe("re-reading the Household after an edit during the sweep", () => {
    const sweepingAroundAnEdit = async (reread: () => Promise<Household | undefined>) => {
      let readsOfAlexAndSam = 0;
      const test = makeTestImportantDates((households) => ({
        ...households,
        findById: async (householdId) => {
          if (householdId === alexAndSam.id && readsOfAlexAndSam++ > 0) return reread();
          return households.findById(householdId);
        },
      }));
      const mom = await test.add(alex, momsBirthday);
      await test.dispatchAt(threeYearsOn);
      let letTheSweepSave = () => {};
      test.remindersRepository.nextSaveWaitsFor(new Promise<void>((resolve) => (letTheSweepSave = resolve)));

      const sweeping = test.importantDates.topUpReminders();
      await new Promise((resolve) => setTimeout(resolve, 10));
      await test.importantDates.editImportantDateFor(sam, mom.id, { ...momsBirthday, month: 4 });
      letTheSweepSave();
      await sweeping;
      return dueTimesOf(test.pendingRemindersOf(alexAndSam));
    };
    const fromWhatWasStored = [
      "2030-03-20T13:00:00.000Z",
      "2030-04-03T13:00:00.000Z",
      "2031-03-20T13:00:00.000Z",
      "2031-04-03T13:00:00.000Z",
    ];

    it("still reschedules from what was stored when the Household is no longer found", async () => {
      expect(await sweepingAroundAnEdit(async () => undefined)).toEqual(fromWhatWasStored);
    });

    it("still reschedules from what was stored when the re-read fails", async () => {
      // Spy: the log line is the only trace the failed re-read leaves.
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});

      expect(
        await sweepingAroundAnEdit(async () => {
          throw new TypeError("connection to Postgres lost: lovekeep-db.internal");
        }),
      ).toEqual(fromWhatWasStored);
      expect(logged.mock.calls).toEqual([
        [`ImportantDate reminders not topped up: household ${alexAndSam.id}, TypeError`],
      ]);
    });
  });
});
