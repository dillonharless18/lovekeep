import { HouseholdId, ImportantDateId, MeetingId, MemberId, TopicId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { ImportantDate } from "../important-dates/core";
import { revealWithConsent, type ConsentedMeeting, type Meeting } from "../meetings/core";
import { recurrenceOf } from "../scheduling/recurrence-for-tests";
import type { Topic } from "../topics/core";
import { buildAgenda } from "./core";

const alex = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const sam = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const householdId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");

const fridayMorning = new Date("2026-11-20T09:30:00.000Z");
const newYork = "America/New_York";
const addedAt = new Date("2026-11-18T19:00:00.000Z");

const topic = (n: number, fields: Partial<Topic>): Topic => ({
  id: TopicId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  author: alex,
  text: `Topic ${n}`,
  privateSince: null,
  position: n,
  addedAt,
  ...fields,
});

const weekendAway = topic(1, { text: "Plan a weekend away" });
const daycare = topic(2, { text: "Daycare costs", author: sam });
const samsSurprise = topic(3, { text: "Alex's birthday surprise", author: sam, privateSince: addedAt });
const alexsWorry = topic(4, { text: "Feeling stretched at work", privateSince: addedAt });
const inbox = [daycare, samsSurprise, alexsWorry, weekendAway];

const sundayEvenings = recurrenceOf(
  {
    cadence: { kind: "every-n-weeks", interval: 1, weekday: "sunday" },
    time: "19:00",
    timeZone: newYork,
    startsOn: "2026-11-22",
  },
  fridayMorning,
);

const inProgress: Meeting = {
  id: MeetingId.parse("7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f"),
  householdId,
  status: "in-progress",
  startedAt: new Date("2026-11-20T09:00:00.000Z"),
};

const consented: ConsentedMeeting = {
  ...inProgress,
  consent: {
    givenAt: new Date("2026-11-20T09:05:00.000Z"),
    recordingMemberId: alex,
    members: [{ id: alex, name: "Alex" }, { id: sam, name: "Sam" }],
  },
};
const bothRevealed = [revealWithConsent(consented.consent), { memberId: sam, givenAt: consented.consent.givenAt }];

const members = [{ id: alex, name: "Alex" }, { id: sam, name: "Sam" }];
const agendaOnAlexsPhone = (input: Omit<Parameters<typeof buildAgenda>[0], "phone" | "members">) =>
  buildAgenda({ ...input, phone: { memberId: alex }, members });

const newTopicTexts = (agenda: ReturnType<typeof agendaOnAlexsPhone>) =>
  agenda.sections.flatMap((section) =>
    section.kind === "new-topics" ? section.topics.map(({ text }) => text) : [],
  );

describe("buildAgenda", () => {
  it("previews the next scheduled Meeting with the inbox's Topics, in order, as new Topics", () => {
    const agenda = agendaOnAlexsPhone({
      topics: [daycare, weekendAway],
      importantDates: [],
      latestMeeting: undefined,
      reveals: [],
      recurrence: sundayEvenings,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(agenda).toEqual({
      meeting: { kind: "scheduled", startsAt: "2026-11-23T00:00:00.000Z", timeZone: "America/New_York" },
      sections: [
        {
          kind: "new-topics",
          topics: [
            { id: weekendAway.id, text: "Plan a weekend away", private: false, author: alex },
            { id: daycare.id, text: "Daycare costs", private: false, author: sam },
          ],
        },
        { kind: "important-dates", importantDates: [] },
      ],
    });
  });

  it("leaves out every Private Topic before Consent is given, its author's own included, without a trace", () => {
    const agenda = agendaOnAlexsPhone({
      topics: inbox,
      importantDates: [],
      latestMeeting: undefined,
      reveals: [],
      recurrence: sundayEvenings,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(newTopicTexts(agenda)).toEqual(["Plan a weekend away", "Daycare costs"]);
    expect(JSON.stringify(agenda)).not.toContain(samsSurprise.id);
    expect(JSON.stringify(agenda)).not.toContain(alexsWorry.id);
  });

  it("leaves off a Private Topic added after Consent, whoever its author is", () => {
    const afterConsent = new Date("2026-11-20T09:15:00.000Z");
    const addedAfterConsent = { privateSince: afterConsent, addedAt: afterConsent };
    const samsNext = topic(5, { ...addedAfterConsent, author: sam });
    const alexsNext = topic(6, { ...addedAfterConsent, author: alex });

    const agenda = agendaOnAlexsPhone({
      topics: [weekendAway, samsNext, alexsNext],
      importantDates: [],
      latestMeeting: consented,
      reveals: bothRevealed,
      recurrence: sundayEvenings,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(newTopicTexts(agenda)).toEqual(["Plan a weekend away"]);
  });

  it("still leaves out every Private Topic while a Meeting in progress has no Consent", () => {
    const agenda = agendaOnAlexsPhone({
      topics: inbox,
      importantDates: [],
      latestMeeting: inProgress,
      reveals: [],
      recurrence: sundayEvenings,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(agenda.meeting).toMatchObject({ kind: "in-progress", consented: false });
    expect(newTopicTexts(agenda)).toEqual(["Plan a weekend away", "Daycare costs"]);
  });

  it("shows only the Recording Member's Private Topics with Consent, holding back the other Member's", () => {
    const agenda = agendaOnAlexsPhone({
      topics: inbox,
      importantDates: [],
      latestMeeting: consented,
      reveals: [revealWithConsent(consented.consent)],
      recurrence: sundayEvenings,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(newTopicTexts(agenda)).toEqual(["Plan a weekend away", "Daycare costs", "Feeling stretched at work"]);
  });

  it("shows every Member's Private Topics made private before their own Reveal", () => {
    const agenda = agendaOnAlexsPhone({
      topics: inbox,
      importantDates: [],
      latestMeeting: consented,
      reveals: bothRevealed,
      recurrence: sundayEvenings,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(agenda.meeting).toEqual({
      kind: "in-progress",
      meetingId: inProgress.id,
      startedAt: "2026-11-20T09:00:00.000Z",
      consented: true,
      heldOn: { kind: "this-phone" },
    });
    expect(newTopicTexts(agenda)).toEqual([
      "Plan a weekend away",
      "Daycare costs",
      "Alex's birthday surprise",
      "Feeling stretched at work",
    ]);
  });

  it("previews the next scheduled Meeting once the last is over, still showing the Private Topics it revealed", () => {
    const agenda = agendaOnAlexsPhone({
      topics: inbox,
      importantDates: [],
      latestMeeting: { ...consented, status: "uploaded" },
      reveals: bothRevealed,
      recurrence: sundayEvenings,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(agenda.meeting).toEqual({
      kind: "scheduled",
      startsAt: "2026-11-23T00:00:00.000Z",
      timeZone: "America/New_York",
    });
    expect(newTopicTexts(agenda)).toContain("Alex's birthday surprise");
  });

  it("still shows a revealed Private Topic once another Meeting has started without Consent", () => {
    const agenda = agendaOnAlexsPhone({
      topics: inbox,
      importantDates: [],
      latestMeeting: {
        ...inProgress,
        id: MeetingId.parse("8d9e0f1a-2b3c-4d4e-8f5a-6b7c8d9e0f1a"),
        startedAt: new Date("2026-11-20T09:20:00.000Z"),
      },
      reveals: bothRevealed,
      recurrence: sundayEvenings,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(agenda.meeting).toMatchObject({ kind: "in-progress", consented: false });
    expect(newTopicTexts(agenda)).toContain("Alex's birthday surprise");
  });

  it("previews an unscheduled next Meeting without a Meeting Schedule", () => {
    const agenda = agendaOnAlexsPhone({
      topics: inbox,
      importantDates: [],
      latestMeeting: undefined,
      reveals: [],
      recurrence: undefined,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(agenda.meeting).toEqual({ kind: "unscheduled" });
    expect(newTopicTexts(agenda)).toEqual(["Plan a weekend away", "Daycare costs"]);
  });

  it("gives the next Meeting at its local time in the Household's zone", () => {
    const agenda = agendaOnAlexsPhone({
      topics: [],
      importantDates: [],
      latestMeeting: undefined,
      reveals: [],
      recurrence: sundayEvenings,
      timeZone: "Europe/London",
      now: fridayMorning,
    });

    expect(agenda.meeting).toEqual({
      kind: "scheduled",
      startsAt: "2026-11-22T19:00:00.000Z",
      timeZone: "Europe/London",
    });
  });

  it("previews the Meeting after a skipped one", () => {
    const skipped = {
      ...sundayEvenings,
      changes: [{ kind: "skipped" as const, occurrence: "2026-11-22" }],
    };

    const agenda = agendaOnAlexsPhone({
      topics: [],
      importantDates: [],
      latestMeeting: undefined,
      reveals: [],
      recurrence: skipped,
      timeZone: newYork,
      now: fridayMorning,
    });

    expect(agenda.meeting).toEqual({
      kind: "scheduled",
      startsAt: "2026-11-30T00:00:00.000Z",
      timeZone: "America/New_York",
    });
  });
});

describe("buildAgenda's upcoming ImportantDates", () => {
  const importantDate = (n: number, fields: Pick<ImportantDate, "title" | "month" | "day">): ImportantDate => ({
    id: ImportantDateId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
    kind: "birthday",
    leadTimeDays: 14,
    addedAt,
    ...fields,
  });
  const mom = importantDate(1, { title: "Mom", month: 12, day: 3 });
  const dad = importantDate(2, { title: "Dad", month: 11, day: 21 });
  const grandma = importantDate(3, { title: "Grandma", month: 3, day: 3 });

  const upcomingIn = (agenda: ReturnType<typeof agendaOnAlexsPhone>) =>
    agenda.sections.flatMap((section) => (section.kind === "important-dates" ? section.importantDates : []));

  const agendaWith = (importantDates: readonly ImportantDate[], timeZone = newYork) =>
    agendaOnAlexsPhone({
      topics: [],
      importantDates,
      latestMeeting: undefined,
      reveals: [],
      recurrence: sundayEvenings,
      timeZone,
      now: fridayMorning,
    });

  it("lists the dates coming up in the next four weeks, soonest first, with the day each falls on", () => {
    expect(upcomingIn(agendaWith([mom, grandma, dad]))).toEqual([
      { importantDate: { id: dad.id, kind: "birthday", title: "Dad", month: 11, day: 21, leadTimeDays: 14 }, on: "2026-11-21" },
      { importantDate: { id: mom.id, kind: "birthday", title: "Mom", month: 12, day: 3, leadTimeDays: 14 }, on: "2026-12-03" },
    ]);
  });

  it("counts the four weeks from the Household's today", () => {
    const thursday = importantDate(4, { title: "Sam", month: 11, day: 19 });

    expect(upcomingIn(agendaWith([thursday], newYork))).toEqual([]);
    expect(upcomingIn(agendaWith([thursday], "Pacific/Honolulu")).map(({ on }) => on)).toEqual(["2026-11-19"]);
  });
});
