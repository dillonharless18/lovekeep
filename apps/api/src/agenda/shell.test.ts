import { HouseholdId, MemberId, type AgendaView } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { makeFakeCalendarInviteSender } from "../scheduling/fake-calendar-invite-sender";
import { makeFakeInviteSendLedger } from "../scheduling/fake-invite-send-ledger";
import { makeFakeMeetingSchedulesRepository } from "../scheduling/fake-meeting-schedules-repository";
import { makeScheduling } from "../scheduling/shell";
import type { Identity } from "../sessions/core";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";
import { makeTopics } from "../topics/shell";
import { makeAgenda } from "./shell";

const alex: Identity = { provider: "apple", subject: "apple-alex" };
const sam: Identity = { provider: "apple", subject: "apple-sam" };
const stranger: Identity = { provider: "apple", subject: "apple-stranger" };

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", email: "alex@example.com", identity: alex },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", email: "sam@example.com", identity: sam },
  ],
};

const fridayMorning = new Date("2026-11-20T09:30:00.000Z");

const setUp = () => {
  const householdsRepository = makeFakeHouseholdsRepository([alexAndSam]);
  const topicsRepository = makeFakeTopicsRepository();
  const meetingsRepository = makeFakeMeetingsRepository();
  const meetingSchedulesRepository = makeFakeMeetingSchedulesRepository();
  const calendars = makeFakeCalendarInviteSender();
  const idGenerator = makeFakeIdGenerator();
  const clock = makeFakeClock(fridayMorning);

  const topics = makeTopics({ householdsRepository, topicsRepository, meetingsRepository, idGenerator, clock });
  const meetings = makeMeetings({ householdsRepository, meetingsRepository, idGenerator, clock });
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: calendars,
    inviteSendLedger: makeFakeInviteSendLedger(),
    clock,
  });
  const agenda = makeAgenda({
    householdsRepository,
    topicsRepository,
    meetingsRepository,
    meetingSchedulesRepository,
    clock,
  });

  const add = async (identity: Identity, text: string, isPrivate = false) => {
    const added = await topics.addTopicFor(identity, { text, private: isPrivate });
    if (!added.ok) throw new Error(added.error);
  };

  const previewFor = async (identity: Identity) => {
    const previewed = await agenda.previewAgendaFor(identity);
    if (!previewed.ok) throw new Error(previewed.error);
    return previewed.value;
  };

  return { agenda, meetings, scheduling, calendars, add, previewFor };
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
      timeZone: "America/New_York",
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

  it("hides each Member's Private Topics from the other until the Meeting starts", async () => {
    const { meetings, add, previewFor } = setUp();
    await add(alex, "Plan a weekend away");
    await add(sam, "Alex's birthday surprise", true);

    expect(newTopicTexts(await previewFor(alex))).toEqual(["Plan a weekend away"]);
    expect(newTopicTexts(await previewFor(sam))).toEqual(["Plan a weekend away", "Alex's birthday surprise"]);

    await meetings.startUnscheduledMeetingFor(sam);

    const started = await previewFor(alex);
    expect(started.meeting).toEqual({ kind: "in-progress", startedAt: fridayMorning.toISOString() });
    expect(newTopicTexts(started)).toEqual(["Plan a weekend away", "Alex's birthday surprise"]);
  });

  it("never puts a Private Topic in a Calendar invite", async () => {
    const { scheduling, calendars, add } = setUp();
    await add(sam, "Alex's birthday surprise", true);

    await scheduling.setScheduleFor(sam, {
      cadence: { kind: "every-n-weeks", interval: 1, weekday: "sunday" },
      time: "19:00",
      timeZone: "America/New_York",
    });

    expect(calendars.calendarOf("alex@example.com")).toHaveLength(1);
    expect(JSON.stringify(calendars.calendarOf("alex@example.com"))).not.toContain("birthday surprise");
  });

  it("does nothing for someone without a Household", async () => {
    const { agenda } = setUp();

    expect(await agenda.previewAgendaFor(stranger)).toEqual({ ok: false, error: "household-not-set-up" });
  });
});
