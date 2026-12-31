import {
  ActionItemId,
  DecisionId,
  err,
  HouseholdId,
  ImportantDateId,
  MeetingId,
  MemberId,
  ok,
  TimeZone,
  TopicId,
  type AgendaView,
  type HouseholdView,
  type ImportantDateView,
  type MeetingView,
  type SummaryView,
  type TopicView,
} from "@lovekeep/shared";
import type { ListedActionItem } from "../action-items/core";
import {
  addTopicLeads,
  afterEndAsked,
  afterMeetingLoaded,
  afterMeetingStarted,
  agendaUntilMeetingIsOver,
  homeAgendaAfterLoading,
  homeMeetingsAfterLoading,
  homeSections,
  homeSummaryAfterLoading,
  leadingAction,
  mayBeAnUnusedSlot,
  meetingToFollow,
  nextMeetingCard,
  endMeetingQuestion,
  startOnReturn,
  startUntilThrownAway,
  type MeetingToEnd,
} from "./core";

const meeting: MeetingView = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  status: "in-progress",
  startedAt: "2026-11-01T09:30:00.000Z",
  consent: null,
  failureReason: null,
};

const underWay = {
  kind: "in-progress",
  meetingId: meeting.id,
  startedAt: meeting.startedAt,
  consented: false,
} as const;
const unscheduled = { kind: "unscheduled" } as const;
const anotherMeetingId = MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e");

describe("afterMeetingStarted", () => {
  it("asks for Consent on a Meeting that has none", () => {
    expect(afterMeetingStarted(ok(meeting))).toEqual({ kind: "needs-consent", meetingId: meeting.id });
  });

  it("says the Meeting has started once Consent is recorded", () => {
    const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex" };
    const consented = {
      ...meeting,
      consent: { givenAt: "2026-11-01T09:31:00.000Z", recordingMemberId: alex.id, members: [alex] },
    };

    expect(afterMeetingStarted(ok(consented))).toEqual({ kind: "started", meetingId: meeting.id });
  });

  it.each(["ended", "uploaded", "processing", "summarized", "failed"] as const)("shows the Meeting as over once it's %s", (status) => {
    expect(afterMeetingStarted(ok({ ...meeting, status }))).toEqual({ kind: "over", meetingId: meeting.id });
  });

  it("says a sixth Meeting in a day can't start", () => {
    expect(afterMeetingStarted(err("too-many-meetings-today"))).toEqual({ kind: "too-many-meetings-today" });
  });

  it("says Lovekeep couldn't be reached", () => {
    expect(afterMeetingStarted(err("unreachable"))).toEqual({ kind: "unreachable" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(afterMeetingStarted(err(error))).toBeUndefined();
  });
});

describe("afterMeetingLoaded", () => {
  it("shows the Meeting as it is now", () => {
    expect(afterMeetingLoaded(ok({ ...meeting, status: "summarized" }))).toEqual({ kind: "over", meetingId: meeting.id });
  });

  it.each(["unreachable", "meeting-not-found", "signed-out"] as const)("keeps what's shown on %s", (error) => {
    expect(afterMeetingLoaded(err(error))).toBeUndefined();
  });
});

describe("mayBeAnUnusedSlot", () => {
  it("is so only when Lovekeep says a recording may be under way", () => {
    expect(mayBeAnUnusedSlot(err("recording-under-way"))).toBe(true);
    const others = [ok(meeting), err("meeting-not-in-progress"), err("meeting-not-found"), err("unreachable"), err("signed-out")] as const;
    expect(others.map(mayBeAnUnusedSlot)).toEqual(others.map(() => false));
  });
});

describe("afterEndAsked", () => {
  const toEnd = { meetingId: meeting.id, heldOn: { kind: "this-phone" } } as const;

  it("is over once Lovekeep ended it, or when it was already recorded or is gone", () => {
    const over = { kind: "over", meetingId: meeting.id };

    expect(afterEndAsked(ok({ ...meeting, status: "ended" }), toEnd)).toEqual(over);
    expect(afterEndAsked(err("meeting-not-in-progress"), toEnd)).toEqual(over);
    expect(afterEndAsked(err("meeting-not-found"), toEnd)).toEqual(over);
  });

  it.each([
    ["recording-under-way", "home.recordingUnderWay"],
    ["unreachable", "common.unreachable"],
  ] as const)("isn't over on %s, and says why", (error, problem) => {
    expect(afterEndAsked(err(error), toEnd)).toEqual({ kind: "not-ended", problem });
  });

  it("says Lovekeep awaits the recording this phone keeps, unless that's another Meeting's or another phone holds this one", () => {
    const problemOf = (ending: MeetingToEnd) => afterEndAsked(err("recording-under-way"), ending);
    const underWayElsewhere = { kind: "not-ended", problem: "home.recordingUnderWay" };

    expect(problemOf({ ...toEnd, keptRecordingOf: meeting.id })).toEqual({ kind: "not-ended", problem: "home.keptRecordingAwaited" });
    expect(problemOf({ ...toEnd, keptRecordingOf: anotherMeetingId })).toEqual(underWayElsewhere);
    expect(problemOf({ ...toEnd, heldOn: { kind: "your-other-phone" }, keptRecordingOf: meeting.id })).toEqual(underWayElsewhere);
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(afterEndAsked(err(error), toEnd)).toBeUndefined();
  });
});

describe("leadingAction", () => {
  const newYork = TimeZone.parse("America/New_York");
  const scheduledFor = (startsAt: string) => ({ kind: "scheduled", startsAt, timeZone: newYork }) as const;
  const sundayEvening = scheduledFor("2026-11-30T00:30:00.000Z");
  const sundayLateEvening = scheduledFor("2026-11-30T04:30:00.000Z");
  const sundayAWeekLater = scheduledFor("2026-12-07T00:30:00.000Z");
  const sundayMorning = new Date("2026-11-29T15:00:00.000Z");
  const pickWhenToMeet = { kind: "pick-when-to-meet" };
  const startMeeting = { kind: "start-meeting" };
  const addTopic = { kind: "add-topic" };
  const notKnownYet = { kind: "not-known-yet" };
  const agreeToRecording = { kind: "agree-to-recording", meetingId: meeting.id };
  const record = { kind: "record", meetingId: meeting.id };
  const over = { kind: "over", meetingId: meeting.id } as const;

  it("is picking when to meet while there is no Meeting Schedule", () => {
    expect(leadingAction({ agendaMeeting: unscheduled, start: undefined }, sundayMorning)).toEqual(pickWhenToMeet);
  });

  it.each([
    ["adding a Topic a second before the day of the Meeting begins", "2026-11-29T04:59:59.000Z", sundayEvening, addTopic],
    ["starting it from the day's first second", "2026-11-29T05:00:00.000Z", sundayEvening, startMeeting],
    ["starting it that evening, when it's already the next day in UTC", "2026-11-30T00:45:00.000Z", sundayEvening, startMeeting],
    ["starting it just after midnight, when it was due late the evening before", "2026-11-30T05:10:00.000Z", sundayLateEvening, startMeeting],
    ["adding a Topic on the usual day, when that Meeting was skipped or moved to another day", "2026-11-29T15:00:00.000Z", sundayAWeekLater, addTopic],
  ])("is, in the Household's time zone, %s", (_, now, agendaMeeting, leads) => {
    expect(leadingAction({ agendaMeeting, start: undefined }, new Date(now))).toEqual(leads);
  });

  it("isn't known before the Agenda has loaded", () => {
    expect(leadingAction({ agendaMeeting: undefined, start: undefined }, sundayMorning)).toEqual(notKnownYet);
  });

  it("is agreeing to recording once a Meeting is under way that not everyone has agreed to record", () => {
    expect(leadingAction({ agendaMeeting: underWay, start: undefined }, sundayMorning)).toEqual(agreeToRecording);
  });

  it("is recording once everyone has agreed", () => {
    expect(leadingAction({ agendaMeeting: { ...underWay, consented: true }, start: undefined }, sundayMorning)).toEqual(record);
  });

  it("follows the Meeting just started here before the Agenda catches up", () => {
    expect(leadingAction({ agendaMeeting: unscheduled, start: { kind: "needs-consent", meetingId: meeting.id } }, sundayMorning)).toEqual(agreeToRecording);
    expect(leadingAction({ agendaMeeting: underWay, start: { kind: "started", meetingId: meeting.id } }, sundayMorning)).toEqual(record);
  });

  it("is recording as soon as the Agenda says everyone agreed to record the Meeting started here", () => {
    const start = { kind: "needs-consent", meetingId: meeting.id } as const;

    expect(leadingAction({ agendaMeeting: { ...underWay, consented: true }, start }, sundayMorning)).toEqual(record);
  });

  it("follows the Meeting started here when the Agenda has a different one under way", () => {
    const another = { ...underWay, meetingId: anotherMeetingId, consented: true };

    expect(leadingAction({ agendaMeeting: another, start: { kind: "needs-consent", meetingId: meeting.id } }, sundayMorning)).toEqual(agreeToRecording);
  });

  it("is adding a Topic once the Meeting started here is recorded, even while the Agenda still has that under way", () => {
    expect(leadingAction({ agendaMeeting: underWay, start: over }, sundayMorning)).toEqual(addTopic);
  });

  it("is agreeing to recording a new Meeting under way after an earlier one was recorded", () => {
    expect(leadingAction({ agendaMeeting: { ...underWay, meetingId: anotherMeetingId }, start: over }, sundayMorning)).toEqual({
      kind: "agree-to-recording",
      meetingId: anotherMeetingId,
    });
  });

  it.each([
    ["too-many-meetings-today", unscheduled, pickWhenToMeet],
    ["too-many-meetings-today", sundayEvening, startMeeting],
    ["unreachable", sundayAWeekLater, addTopic],
    ["unreachable", undefined, notKnownYet],
  ] as const)("stays the same, with a notice, when starting a Meeting ended %s", (kind, agendaMeeting, leads) => {
    expect(leadingAction({ agendaMeeting, start: { kind } }, sundayMorning)).toEqual({ ...leads, notice: { kind } });
  });
});

describe("leadingAction while the phone keeps a recording", () => {
  const started = { kind: "started", meetingId: meeting.id } as const;
  const keeping = { agendaMeeting: undefined, start: undefined, keptRecordingOf: meeting.id };

  it("offers nothing that would record another, only the end of the Meeting under way", () => {
    expect(leadingAction(keeping, new Date())).toEqual({ kind: "recording-kept", keptRecordingOf: meeting.id });
    expect(leadingAction({ ...keeping, start: started }, new Date())).toEqual({
      kind: "recording-kept",
      keptRecordingOf: meeting.id,
      underWay: { meetingId: meeting.id },
    });
  });

  it("still tells of a Meeting on another phone, with adding a Topic no longer leading", () => {
    const heldOn = { kind: "partners-phone", name: "Sam" } as const;
    const action = leadingAction({ ...keeping, start: { ...started, heldOn } }, new Date());

    expect(action).toEqual({ kind: "held-elsewhere", meetingId: meeting.id, held: heldOn, keptRecordingOf: meeting.id });
    expect(addTopicLeads(action)).toBe(false);
  });
});

describe("addTopicLeads", () => {
  it("is so when there's nothing to start or record here, a Meeting on another phone included", () => {
    const elsewhere = leadingAction({ agendaMeeting: { ...underWay, heldOn: { kind: "your-other-phone" } }, start: undefined }, new Date(meeting.startedAt));

    expect(elsewhere).toEqual({ kind: "held-elsewhere", meetingId: meeting.id, held: { kind: "your-other-phone" } });
    expect(addTopicLeads(elsewhere)).toBe(true);
    expect(addTopicLeads({ kind: "add-topic" })).toBe(true);
    expect(addTopicLeads({ kind: "record", meetingId: meeting.id })).toBe(false);
  });
});

describe("startOnReturn", () => {
  it.each(["on-partners-phone", "on-your-other-phone"] as const)("forgets a start refused as %s, which may be over by now", (kind) => {
    expect(startOnReturn({ kind })).toBeUndefined();
  });

  it("keeps everything else", () => {
    expect(startOnReturn({ kind: "unreachable" })).toEqual({ kind: "unreachable" });
    expect(startOnReturn({ kind: "started", meetingId: meeting.id })).toEqual({ kind: "started", meetingId: meeting.id });
  });
});

describe("endMeetingQuestion", () => {
  const { id: meetingId } = meeting;
  const aboutThePartner = { key: "home.endMeetingQuestion", values: { partner: "Alex" } };

  it("warns of a recording on another phone, unless Lovekeep says the Meeting is on this one", () => {
    expect(endMeetingQuestion({ meetingId, heldOn: { kind: "this-phone" } }, "Alex")).toEqual({ key: "home.endMeetingQuestionThisPhone" });
    expect(endMeetingQuestion({ meetingId, heldOn: { kind: "your-other-phone" } }, "Alex")).toEqual({ key: "home.endMeetingQuestionOtherPhone" });
    expect(endMeetingQuestion({ meetingId, heldOn: { kind: "partners-phone", name: "Alex" } }, "Alex")).toEqual(aboutThePartner);
    expect(endMeetingQuestion({ meetingId, heldOn: undefined }, "Alex")).toEqual(aboutThePartner);
  });

  it("says a recording this phone keeps stays, still warning of one on another phone", () => {
    const keptRecordingOf = meetingId;

    expect(endMeetingQuestion({ meetingId, heldOn: { kind: "this-phone" }, keptRecordingOf }, "Alex")).toEqual({
      key: "home.endMeetingQuestionRecordingKept",
    });
    expect(endMeetingQuestion({ meetingId, heldOn: { kind: "partners-phone", name: "Alex" }, keptRecordingOf }, "Alex")).toEqual({
      ...aboutThePartner,
      more: "home.keptRecordingStays",
    });
  });
});

describe("agendaUntilMeetingIsOver", () => {
  const dueLateOnSunday = { kind: "scheduled", startsAt: "2026-11-30T04:30:00.000Z", timeZone: TimeZone.parse("America/New_York") } as const;
  const agendaOf = (agendaMeeting: AgendaView["meeting"]): AgendaView => ({ meeting: agendaMeeting, sections: [] });
  const daysLater = new Date("2026-12-02T15:00:00.000Z");

  it("is the Agenda until an hour after its scheduled Meeting was due, past midnight included, then none", () => {
    const agenda = agendaOf(dueLateOnSunday);

    expect(agendaUntilMeetingIsOver(agenda, [], new Date("2026-11-30T05:29:59.000Z"))).toEqual(agenda);
    expect(agendaUntilMeetingIsOver(agenda, [], new Date("2026-11-30T05:30:00.000Z"))).toBeUndefined();
    expect(agendaUntilMeetingIsOver(agenda, [], daysLater)).toBeUndefined();
  });

  it.each([underWay, unscheduled])("stays the Agenda however old it is while its Meeting is $kind", (agendaMeeting) => {
    expect(agendaUntilMeetingIsOver(agendaOf(agendaMeeting), [], daysLater)).toEqual(agendaOf(agendaMeeting));
  });

  it("is none once the recording of the Meeting under way was thrown away, and stays for another's", () => {
    expect(agendaUntilMeetingIsOver(agendaOf(underWay), [meeting.id], daysLater)).toBeUndefined();
    expect(agendaUntilMeetingIsOver(agendaOf(underWay), [anotherMeetingId], daysLater)).toEqual(agendaOf(underWay));
  });
});

describe("startUntilThrownAway", () => {
  it("counts the Meeting started here as over once its recording was thrown away, and leaves any other alone", () => {
    const started = { kind: "started", meetingId: meeting.id } as const;

    expect(startUntilThrownAway(started, [meeting.id])).toEqual({ kind: "over", meetingId: meeting.id });
    expect(startUntilThrownAway(started, [anotherMeetingId])).toEqual(started);
    expect(startUntilThrownAway({ kind: "unreachable" }, [meeting.id])).toEqual({ kind: "unreachable" });
  });
});

describe("meetingToFollow", () => {
  it("is the Meeting under way, whether it was started here or the Agenda names it", () => {
    expect(meetingToFollow({ agendaMeeting: undefined, start: { kind: "needs-consent", meetingId: meeting.id } })).toBe(meeting.id);
    expect(meetingToFollow({ agendaMeeting: undefined, start: { kind: "started", meetingId: meeting.id } })).toBe(meeting.id);
    expect(meetingToFollow({ agendaMeeting: underWay, start: undefined })).toBe(meeting.id);
  });

  it("is none once the Meeting is recorded, or when there is none", () => {
    const over = { kind: "over", meetingId: meeting.id } as const;

    expect(meetingToFollow({ agendaMeeting: underWay, start: over })).toBeUndefined();
    expect(meetingToFollow({ agendaMeeting: unscheduled, start: undefined })).toBeUndefined();
  });
});

describe("nextMeetingCard", () => {
  const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", loveLanguages: [], linked: true, you: true };
  const sam = { id: MemberId.parse("6b2e3d4c-5f60-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", loveLanguages: [], linked: true, you: false };
  const household: HouseholdView = {
    id: HouseholdId.parse("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"),
    language: "en",
    timeZone: TimeZone.parse("America/New_York"),
    members: [alex, sam],
  };

  const topic = (n: number, author: MemberId, isPrivate = false): TopicView => ({
    id: TopicId.parse(`1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f${n}`),
    text: `Topic ${n}`,
    private: isPrivate,
    author,
  });

  const importantDate = (n: number, kind: "birthday" | "anniversary", title: string): ImportantDateView => ({
    id: ImportantDateId.parse(`2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6${n}`),
    kind,
    title,
    month: 12,
    day: 14,
    leadTimeDays: 7,
  });

  const sundayEveningInNewYork = "2026-11-30T00:30:00.000Z";
  const scheduled: AgendaView["meeting"] = {
    kind: "scheduled",
    startsAt: sundayEveningInNewYork,
    timeZone: TimeZone.parse("America/New_York"),
  };
  const agendaWith = (overrides: Partial<AgendaView>): AgendaView => ({ meeting: scheduled, sections: [], ...overrides });
  const mondayMorning = new Date("2026-11-23T14:00:00.000Z");

  it("counts each Member's new Topics in their colour, in Household order, including a Member with none", () => {
    const agenda = agendaWith({
      sections: [{ kind: "new-topics", topics: [topic(1, sam.id), topic(2, alex.id), topic(3, sam.id)] }],
    });

    expect(nextMeetingCard(agenda, household, mondayMorning).topicCounts).toEqual([
      { memberId: alex.id, name: "Alex", tone: "coral", count: 1 },
      { memberId: sam.id, name: "Sam", tone: "teal", count: 2 },
    ]);
  });

  it("counts only Members with new Topics while there is no Meeting Schedule", () => {
    const topics = agendaWith({ meeting: unscheduled, sections: [{ kind: "new-topics", topics: [topic(1, sam.id)] }] });

    expect(nextMeetingCard(topics, household, mondayMorning).topicCounts).toMatchObject([{ name: "Sam", count: 1 }]);
    expect(nextMeetingCard(agendaWith({ meeting: unscheduled }), household, mondayMorning).topicCounts).toEqual([]);
  });

  it("leaves private Topics out of the counts until Consent is given", () => {
    const topics = [topic(1, alex.id, true), topic(2, alex.id)];
    const before = agendaWith({ sections: [{ kind: "new-topics", topics }] });
    const started = { ...before, meeting: underWay };
    const agreed = { ...before, meeting: { ...underWay, consented: true } };

    expect(nextMeetingCard(before, household, mondayMorning).topicCounts[0]?.count).toBe(1);
    expect(nextMeetingCard(started, household, mondayMorning).topicCounts[0]?.count).toBe(1);
    expect(nextMeetingCard(agreed, household, mondayMorning).topicCounts[0]?.count).toBe(2);
  });

  it.each([
    ["the Monday before", "2026-11-23T14:00:00.000Z", { key: "home.nextMeetingInDays", values: { count: 6 } }],
    ["late on the Saturday before, in the Meeting's zone", "2026-11-29T04:30:00.000Z", { key: "home.nextMeetingTomorrow" }],
    ["on the Sunday morning", "2026-11-29T15:00:00.000Z", { key: "home.nextMeetingToday" }],
  ])("says how many calendar days away a scheduled Meeting is, %s", (_, now, when) => {
    expect(nextMeetingCard(agendaWith({}), household, new Date(now)).when).toEqual(when);
  });

  it("gives a scheduled Meeting's day and time in its zone and the Household's language", () => {
    expect(nextMeetingCard(agendaWith({}), household, mondayMorning).startsAt).toBe("Sunday, November 29 at 7:30 PM");
  });

  it("says when the Meeting is under way or not scheduled, with no time", () => {
    const during = agendaWith({ meeting: underWay });
    const withoutSchedule = agendaWith({ meeting: unscheduled });

    expect(nextMeetingCard(during, household, mondayMorning)).toMatchObject({ when: { key: "home.meetingUnderWay" } });
    expect(nextMeetingCard(withoutSchedule, household, mondayMorning)).toMatchObject({ when: { key: "home.noMeetingScheduled" } });
    expect(nextMeetingCard(withoutSchedule, household, mondayMorning).startsAt).toBeUndefined();
  });

  it("names the kind of the soonest Important date coming up, and none when nothing is", () => {
    const comingUp = agendaWith({
      sections: [
        {
          kind: "important-dates",
          importantDates: [
            { importantDate: importantDate(1, "birthday", "Mum"), on: "2026-12-14" },
            { importantDate: importantDate(2, "anniversary", "Wedding"), on: "2026-12-02" },
          ],
        },
      ],
    });

    expect(nextMeetingCard(comingUp, household, mondayMorning).importantDateSoon).toBe("anniversary");
    expect(nextMeetingCard(agendaWith({}), household, mondayMorning).importantDateSoon).toBeUndefined();
  });
});

describe("homeAgendaAfterLoading", () => {
  const agenda: AgendaView = { meeting: { kind: "unscheduled" }, sections: [] };

  it("shows the loaded Agenda", () => {
    expect(homeAgendaAfterLoading(ok(agenda))).toEqual(agenda);
  });

  it("keeps what's shown, with no second alert, when Lovekeep can't be reached", () => {
    expect(homeAgendaAfterLoading(err("unreachable"))).toBeUndefined();
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(homeAgendaAfterLoading(err(error))).toBeUndefined();
  });
});

describe("homeSections", () => {
  const decisions = [1, 2, 3, 4].map((n) => ({
    id: DecisionId.parse(`3a4b5c6d-7e8f-4a9b-8c0d-1e2f3a4b5c6${n}`),
    text: `Decision ${n}`,
  }));
  const summarized = { ...meeting, status: "summarized" } as const;
  const later = { ...meeting, id: anotherMeetingId, startedAt: "2026-11-08T09:30:00.000Z" };
  const summary: SummaryView = {
    meetingId: meeting.id,
    startedAt: meeting.startedAt,
    decisions: decisions.slice(0, 2),
    actionItems: [],
    memories: [],
  };
  const actionItem = (n: number, changes: Partial<ListedActionItem> = {}): ListedActionItem => ({
    id: ActionItemId.parse(`4a5b6c7d-8e9f-4a0b-8c1d-2e3f4a5b6c7${n}`),
    text: `To do ${n}`,
    owner: null,
    dueOn: null,
    addedByHand: false,
    done: false,
    ...changes,
  });
  const summaryShown = { meetingId: meeting.id, startedAt: meeting.startedAt, decisions: decisions.slice(0, 2) };

  it("shows nothing before a Meeting is recorded, or before the Meetings have loaded, not even an ActionItem added by hand", () => {
    const nothing = { lastMeeting: undefined, actionItems: undefined };

    expect(homeSections({ meetings: [], summary: undefined, actionItems: [actionItem(1)] })).toEqual(nothing);
    expect(homeSections({ meetings: undefined, summary: undefined, actionItems: [actionItem(1)] })).toEqual(nothing);
  });

  it("shows the Decisions of the newest summarized Meeting", () => {
    const older = { ...summarized, id: anotherMeetingId, startedAt: "2026-10-25T09:30:00.000Z" };

    expect(homeSections({ meetings: [summarized, older], summary, actionItems: [] }).lastMeeting).toEqual({
      withoutSummary: undefined,
      summarized: summaryShown,
    });
  });

  it("shows the first three Decisions when there are more", () => {
    const { lastMeeting } = homeSections({ meetings: [summarized], summary: { ...summary, decisions }, actionItems: [] });

    expect(lastMeeting?.summarized?.decisions?.map(({ text }) => text)).toEqual(["Decision 1", "Decision 2", "Decision 3"]);
  });

  it("knows no Decisions until the newest summarized Meeting's own Summary has loaded", () => {
    const newlySummarized = { ...later, status: "summarized" } as const;
    const decisionsUnknown = { meetingId: later.id, startedAt: later.startedAt, decisions: undefined };

    expect(homeSections({ meetings: [newlySummarized, summarized], summary, actionItems: [] }).lastMeeting?.summarized).toEqual(decisionsUnknown);
    expect(homeSections({ meetings: [newlySummarized], summary: undefined, actionItems: [] }).lastMeeting?.summarized).toEqual(decisionsUnknown);
  });

  it.each(["uploaded", "processing", "failed"] as const)("shows the newest Meeting while it's %s, above the last one summarized", (status) => {
    const withoutSummary = { ...later, status };

    expect(homeSections({ meetings: [withoutSummary, summarized], summary, actionItems: [] }).lastMeeting).toEqual({
      withoutSummary,
      summarized: summaryShown,
    });
  });

  it("leaves a failed Meeting to past Meetings once a later one is recorded", () => {
    const failed = { ...meeting, status: "failed" } as const;
    const newlySummarized = { ...later, status: "summarized" } as const;
    const newlyFailed = { ...later, status: "failed" } as const;

    expect(homeSections({ meetings: [newlySummarized, failed], summary: undefined, actionItems: [] }).lastMeeting?.withoutSummary).toBeUndefined();
    expect(homeSections({ meetings: [newlyFailed, failed], summary: undefined, actionItems: [] }).lastMeeting?.withoutSummary).toEqual(newlyFailed);
  });

  const actionItemsShown = (...actionItems: readonly ListedActionItem[]) =>
    homeSections({ meetings: [summarized], summary, actionItems }).actionItems;

  it("shows no ActionItems when there are none, or before they have loaded", () => {
    expect(actionItemsShown()).toBeUndefined();
    expect(homeSections({ meetings: [summarized], summary, actionItems: undefined }).actionItems).toBeUndefined();
  });

  it("shows the ActionItems soonest due first, whoever they belong to, those without a due date last", () => {
    const [undated, later, sooner] = [actionItem(1), actionItem(2, { dueOn: "2026-11-20" }), actionItem(3, { dueOn: "2026-11-10" })];

    expect(actionItemsShown(undated, later, sooner)).toEqual({
      actionItems: [sooner, later, undated],
      openCount: 3,
      hasMore: false,
    });
  });

  it("shows five at most, and says there are more", () => {
    const six = [1, 2, 3, 4, 5, 6].map((n) => actionItem(n));

    expect(actionItemsShown(...six)).toEqual({ actionItems: six.slice(0, 5), openCount: 6, hasMore: true });
    expect(actionItemsShown(...six.slice(0, 5))?.hasMore).toBe(false);
  });

  it("keeps one just marked done in its place, no longer counted as open", () => {
    const [ticked, open] = [actionItem(1, { done: true }), actionItem(2)];

    expect(actionItemsShown(ticked, open)).toEqual({ actionItems: [ticked, open], openCount: 1, hasMore: false });
  });
});

describe("homeMeetingsAfterLoading", () => {
  it("shows the recorded Meetings Lovekeep listed", () => {
    const failed = { ...meeting, status: "failed" } as const;

    expect(homeMeetingsAfterLoading(ok({ meetings: [meeting, failed], nextBefore: null }))?.meetings).toEqual([failed]);
  });

  it.each(["unreachable", "signed-out", "household-not-set-up"] as const)("keeps what's shown on %s", (error) => {
    expect(homeMeetingsAfterLoading(err(error))).toBeUndefined();
  });
});

describe("homeSummaryAfterLoading", () => {
  const summary: SummaryView = { meetingId: meeting.id, startedAt: meeting.startedAt, decisions: [], actionItems: [], memories: [] };

  it("shows the loaded Summary", () => {
    expect(homeSummaryAfterLoading(ok(summary))).toEqual(summary);
  });

  it.each(["unreachable", "not-summarized", "meeting-not-found", "signed-out"] as const)("keeps what's shown on %s", (error) => {
    expect(homeSummaryAfterLoading(err(error))).toBeUndefined();
  });

  it("keeps what's shown when there was no Summary to ask for", () => {
    expect(homeSummaryAfterLoading(undefined)).toBeUndefined();
  });
});
