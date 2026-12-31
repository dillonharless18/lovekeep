import { HouseholdId, MemberId, type AgendaView } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeImportantDatesRepository } from "../important-dates/fake-important-dates-repository";
import { makeImportantDates } from "../important-dates/shell";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { makeFakeCalendarInviteSender } from "../scheduling/fake-calendar-invite-sender";
import { makeFakePushNotifier } from "../reminders/fake-push-notifier";
import { makeFakeRemindersRepository } from "../reminders/fake-reminders-repository";
import { makeReminders } from "../reminders/shell";
import { makeFakeInviteSendLedger } from "../scheduling/fake-invite-send-ledger";
import { makeFakeMeetingSchedulesRepository } from "../scheduling/fake-meeting-schedules-repository";
import { makePreMeetingReminders } from "../scheduling/pre-meeting-reminders";
import { makeScheduling } from "../scheduling/shell";
import type { Identity } from "../sessions/core";
import { storeFailed, storeUploaded } from "../testing/meetings";
import { remindersOnFakes } from "../testing/reminders";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";
import { makeTopics } from "../topics/shell";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import { makeAgenda } from "./shell";

const alex: Identity = { provider: "apple", subject: "apple-alex" };
const sam: Identity = { provider: "apple", subject: "apple-sam" };
const stranger: Identity = { provider: "apple", subject: "apple-stranger" };

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", email: "alex@example.com", identity: alex },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", email: "sam@example.com", identity: sam },
  ],
};

const fridayMorning = new Date("2026-11-20T09:30:00.000Z");
const laterThatMorning = new Date("2026-11-20T10:15:00.000Z");
const threeHoursLater = new Date("2026-11-20T12:30:00.000Z");

const setUp = (household = alexAndSam) => {
  const householdsRepository = makeFakeHouseholdsRepository([household]);
  const topicsRepository = makeFakeTopicsRepository({ householdsRepository });
  const meetingsRepository = makeFakeMeetingsRepository();
  const meetingSchedulesRepository = makeFakeMeetingSchedulesRepository();
  const importantDatesRepository = makeFakeImportantDatesRepository();
  const idGenerator = makeFakeIdGenerator();
  const clock = makeFakeClock(fridayMorning);

  const topics = makeTopics({ householdsRepository, topicsRepository, meetingsRepository, idGenerator, clock });
  const meetings = makeMeetings({ householdsRepository, meetingsRepository, audioStore: makeFakeAudioStore(clock), workQueue: makeIdleWorkQueue(), entitlementProvider: makeFakeEntitlementProvider(), idGenerator, clock });
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: makeFakeCalendarInviteSender(),
    inviteSendLedger: makeFakeInviteSendLedger(),
    preMeetingReminders: makePreMeetingReminders({
      householdsRepository,
      meetingSchedulesRepository,
      reminders: remindersOnFakes(clock).reminders,
      clock,
    }),
    clock,
  });
  const importantDates = makeImportantDates({
    households: householdsRepository,
    importantDatesRepository,
    reminders: makeReminders({
      remindersRepository: makeFakeRemindersRepository(),
      pushNotifier: makeFakePushNotifier({ clock }),
      idGenerator,
      clock,
    }),
    idGenerator,
    clock,
  });
  const agenda = makeAgenda({
    householdsRepository,
    topicsRepository,
    importantDatesRepository,
    meetingsRepository,
    meetingSchedulesRepository,
    clock,
  });

  const add = async (identity: Identity, text: string, isPrivate = false) => {
    const added = await topics.addTopicFor(identity, { text, private: isPrivate });
    if (!added.ok) throw new Error(added.error);
    return added.value;
  };

  const previewFor = async (identity: Identity) => {
    const previewed = await agenda.previewAgendaFor(identity);
    if (!previewed.ok) throw new Error(previewed.error);
    return previewed.value;
  };

  const start = async (identity: Identity) => {
    const started = await meetings.startUnscheduledMeetingFor(identity);
    if (!started.ok) throw new Error(started.error);
    return started.value.meeting.id;
  };

  return { agenda, topics, meetings, meetingsRepository, scheduling, importantDates, meetingSchedulesRepository, clock, add, previewFor, start };
};

const newTopicTexts = (agenda: AgendaView) =>
  agenda.sections.flatMap((section) =>
    section.kind === "new-topics" ? section.topics.map(({ text }) => text) : [],
  );

describe("previewAgendaFor", () => {
  it("previews the next scheduled Meeting with the inbox's Topics", async () => {
    const { scheduling, add, previewFor } = setUp();
    await scheduling.setScheduleFor(alex, {
      cadence: { kind: "every-n-weeks", interval: 1, weekday: "sunday" },
      time: "19:00",
    });
    await add(alex, "Plan a weekend away");
    await add(sam, "Daycare costs");

    const agenda = await previewFor(sam);

    expect(agenda.meeting).toEqual({
      kind: "scheduled",
      startsAt: "2026-11-23T00:00:00.000Z",
      timeZone: "America/New_York",
    });
    expect(newTopicTexts(agenda)).toEqual(["Plan a weekend away", "Daycare costs"]);
  });

  it("previews the next Meeting in the Household's zone, not the one the calendars hold the invite in", async () => {
    const { meetingSchedulesRepository, previewFor } = setUp({ ...alexAndSam, timeZone: "Asia/Tokyo" });
    await meetingSchedulesRepository.save({
      householdId: alexAndSam.id,
      recurrence: {
        rule: { cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" }, time: "19:00", firstOn: "2026-11-24" },
        changes: [],
      },
      invite: { sequence: 0, holders: [], upToDate: true, timeZone: "America/New_York" },
    });

    const { meeting } = await previewFor(alex);

    expect(meeting).toEqual({ kind: "scheduled", startsAt: "2026-11-24T10:00:00.000Z", timeZone: "Asia/Tokyo" });
  });

  it("holds back each Member's Private Topics from both Members until that Member's own Reveal, Consent being the Recording Member's", async () => {
    const { meetings, add, previewFor, start } = setUp();
    await add(alex, "Plan a weekend away");
    await add(alex, "Feeling stretched at work", true);
    await add(sam, "Alex's birthday surprise", true);
    const bothSee = async (texts: readonly string[]) => {
      for (const member of [alex, sam]) expect(newTopicTexts(await previewFor(member))).toEqual(texts);
    };

    await bothSee(["Plan a weekend away"]);
    const meetingId = await start(sam);
    await bothSee(["Plan a weekend away"]);
    await meetings.recordConsentFor(sam, meetingId);
    await bothSee(["Plan a weekend away", "Alex's birthday surprise"]);
    await meetings.revealPrivateTopicsFor(alex, meetingId);
    await bothSee(["Plan a weekend away", "Feeling stretched at work", "Alex's birthday surprise"]);
  });

  it("shows a Private Topic added between a Meeting's start and its Consent", async () => {
    const { meetings, clock, add, previewFor, start } = setUp();
    const meetingId = await start(sam);
    clock.set(laterThatMorning);
    await add(sam, "Alex's birthday surprise", true);

    await meetings.recordConsentFor(sam, meetingId);

    expect(newTopicTexts(await previewFor(alex))).toEqual(["Alex's birthday surprise"]);
    expect(newTopicTexts(await previewFor(sam))).toEqual(["Alex's birthday surprise"]);
  });

  it("still shows a revealed Private Topic once its Meeting has failed", async () => {
    const { meetings, meetingsRepository, add, previewFor, start } = setUp();
    await add(sam, "Alex's birthday surprise", true);
    const meetingId = await start(sam);
    await meetings.recordConsentFor(sam, meetingId);

    expect((await storeFailed(meetingsRepository, { householdId: alexAndSam.id, id: meetingId })).ok).toBe(true);

    expect(newTopicTexts(await previewFor(alex))).toEqual(["Alex's birthday surprise"]);
  });

  it("holds back a Private Topic added after its author's Reveal, from its author too, until their next", async () => {
    const { meetings, meetingsRepository, clock, add, previewFor, start } = setUp();
    const firstMeeting = await start(sam);
    await meetings.recordConsentFor(sam, firstMeeting);
    clock.set(laterThatMorning);
    await add(alex, "Feeling stretched at work", true);

    expect(newTopicTexts(await previewFor(alex))).toEqual([]);
    expect(newTopicTexts(await previewFor(sam))).toEqual([]);

    await storeUploaded(meetingsRepository, { householdId: alexAndSam.id, id: firstMeeting });
    const nextMeeting = await start(sam);
    await meetings.recordConsentFor(sam, nextMeeting);
    expect(newTopicTexts(await previewFor(alex))).toEqual([]);
    await meetings.revealPrivateTopicsFor(alex, nextMeeting);
    expect(newTopicTexts(await previewFor(alex))).toEqual(["Feeling stretched at work"]);
    expect(newTopicTexts(await previewFor(sam))).toEqual(["Feeling stretched at work"]);
  });

  it("holds back a Topic made private after Consent, from its author too, until the next Consent", async () => {
    const { topics, meetings, meetingsRepository, clock, add, previewFor, start } = setUp();
    const daycare = await add(sam, "Daycare costs");
    const firstMeeting = await start(sam);
    await meetings.recordConsentFor(sam, firstMeeting);
    clock.set(laterThatMorning);
    await topics.editTopicFor(sam, daycare.id, { private: true });

    expect(newTopicTexts(await previewFor(alex))).toEqual([]);
    expect(newTopicTexts(await previewFor(sam))).toEqual([]);

    await storeUploaded(meetingsRepository, { householdId: alexAndSam.id, id: firstMeeting });
    await meetings.recordConsentFor(sam, await start(sam));
    expect(newTopicTexts(await previewFor(alex))).toEqual(["Daycare costs"]);
    expect(newTopicTexts(await previewFor(sam))).toEqual(["Daycare costs"]);
  });

  it("still shows a revealed Private Topic once its Meeting is uploaded and another starts without Consent", async () => {
    const { meetings, meetingsRepository, clock, add, previewFor, start } = setUp();
    await add(sam, "Alex's birthday surprise", true);
    const firstMeeting = await start(sam);
    await meetings.recordConsentFor(sam, firstMeeting);
    await storeUploaded(meetingsRepository, { householdId: alexAndSam.id, id: firstMeeting });
    clock.set(laterThatMorning);

    const secondMeeting = await start(alex);

    const agenda = await previewFor(alex);
    expect(agenda.meeting).toMatchObject({ kind: "in-progress", meetingId: secondMeeting, consented: false });
    expect(newTopicTexts(agenda)).toEqual(["Alex's birthday surprise"]);
  });

  it("shows no Meeting in progress once three hours have passed, holding back the Private Topics it never revealed", async () => {
    const { clock, add, previewFor, start } = setUp();
    await add(sam, "Alex's birthday surprise", true);
    await start(sam);
    clock.set(threeHoursLater);

    const agenda = await previewFor(alex);

    expect(agenda.meeting).toEqual({ kind: "unscheduled" });
    expect(newTopicTexts(agenda)).toEqual([]);
  });

  it("follows the newer Meeting when an ended one's recording arrives late, revealing nothing more", async () => {
    const { meetings, meetingsRepository, clock, add, previewFor, start } = setUp();
    await add(sam, "Alex's birthday surprise", true);
    const ended = await start(sam);
    await meetings.recordConsentFor(sam, ended);
    clock.set(threeHoursLater);
    await add(sam, "Feeling stretched at work", true);
    const newer = await start(alex);

    expect((await storeUploaded(meetingsRepository, { householdId: alexAndSam.id, id: ended })).ok).toBe(true);

    const agenda = await previewFor(alex);
    expect(agenda.meeting).toMatchObject({ kind: "in-progress", meetingId: newer, consented: false });
    expect(newTopicTexts(agenda)).toEqual(["Alex's birthday surprise"]);
  });

  it("brings up the Household's ImportantDates falling in the next four weeks", async () => {
    const { importantDates, previewFor } = setUp();
    await importantDates.addImportantDateFor(alex, { kind: "birthday", title: "Mom", month: 12, day: 3, leadTimeDays: 14 });
    await importantDates.addImportantDateFor(sam, { kind: "birthday", title: "Dad", month: 3, day: 3, leadTimeDays: 14 });

    const agenda = await previewFor(sam);

    expect(
      agenda.sections.flatMap((section) =>
        section.kind === "important-dates" ? section.importantDates.map(({ importantDate, on }) => [importantDate.title, on]) : [],
      ),
    ).toEqual([["Mom", "2026-12-03"]]);
  });

  it("does nothing for someone without a Household", async () => {
    const { agenda } = setUp();

    expect(await agenda.previewAgendaFor(stranger)).toEqual({ ok: false, error: "household-not-set-up" });
  });
});
