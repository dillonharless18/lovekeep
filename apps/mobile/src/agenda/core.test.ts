import { err, ImportantDateId, MeetingId, MemberId, ok, TopicId, type AgendaView } from "@lovekeep/shared";
import {
  agendaMeetingLine,
  agendaTitle,
  importantDatesComingUp,
  privateTopicsHint,
  screenAfterLoading,
  topicsToPreview,
  whenItComesUp,
} from "./core";

const weekendAway = {
  id: TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
  text: "Plan a weekend away",
  private: false,
  author: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
};

const meetingUnderWay = {
  kind: "in-progress",
  meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  startedAt: "2026-11-20T09:00:00.000Z",
  consented: false,
} as const;

const sundayEvening: AgendaView = {
  meeting: { kind: "scheduled", startsAt: "2026-11-23T00:00:00.000Z", timeZone: "America/New_York" },
  sections: [{ kind: "new-topics", topics: [weekendAway] }],
};

describe("screenAfterLoading", () => {
  it("shows the loaded Agenda", () => {
    expect(screenAfterLoading(ok(sundayEvening))).toEqual({ kind: "loaded", agenda: sundayEvening });
  });

  it("offers a retry when Lovekeep can't be reached", () => {
    expect(screenAfterLoading(err("unreachable"))).toEqual({ kind: "unreachable" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(screenAfterLoading(err(error))).toBeUndefined();
  });
});

describe("agendaTitle", () => {
  it("calls it this meeting's Agenda once the Meeting is under way, and the next one's before", () => {
    const underWay: AgendaView = { ...sundayEvening, meeting: meetingUnderWay };

    expect(agendaTitle(sundayEvening)).toBe("agenda.title");
    expect(agendaTitle(underWay)).toBe("agenda.titleDuringMeeting");
  });
});

describe("agendaMeetingLine", () => {
  it("says when the scheduled Meeting is, in the schedule's time zone and the Household's language", () => {
    expect(agendaMeetingLine(sundayEvening.meeting, "en")).toEqual({
      key: "agenda.scheduled",
      values: { when: "Sunday, November 22, 2026 at 7:00 PM" },
    });
  });

  it.each([
    [meetingUnderWay, "agenda.inProgress"],
    [{ kind: "unscheduled" }, "agenda.unscheduled"],
  ] as const)("names a Meeting that is %o", (meeting, key) => {
    expect(agendaMeetingLine(meeting, "en")).toEqual({ key });
  });
});

const yourWorry = {
  ...weekendAway,
  id: TopicId.parse("2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d"),
  text: "Feeling stretched at work",
  private: true,
};

const withBothTopics = (meeting: AgendaView["meeting"]): AgendaView => ({
  meeting,
  sections: [{ kind: "new-topics", topics: [weekendAway, yourWorry] }],
});

const scheduled = withBothTopics(sundayEvening.meeting);
const unscheduled = withBothTopics({ kind: "unscheduled" });
const inProgress = withBothTopics(meetingUnderWay);
const consented = withBothTopics({ ...meetingUnderWay, consented: true });

describe("topicsToPreview", () => {
  it.each([
    ["scheduled", scheduled],
    ["unscheduled", unscheduled],
    ["started but not yet agreed to", inProgress],
  ])("leaves your own Private Topic out of the preview of a Meeting that is %s", (_, agenda) => {
    expect(topicsToPreview(agenda)).toEqual([weekendAway]);
  });

  it("shows your Private Topic, still marked private, once Consent is given", () => {
    expect(topicsToPreview(consented)).toEqual([weekendAway, yourWorry]);
  });
});

describe("privateTopicsHint", () => {
  it("says Private Topics appear once Consent is given, and nothing once it has been", () => {
    expect(privateTopicsHint(scheduled)).toBe("agenda.privateHintBefore");
    expect(privateTopicsHint(unscheduled)).toBe("agenda.privateHintBefore");
    expect(privateTopicsHint(inProgress)).toBe("agenda.privateHintBefore");
    expect(privateTopicsHint(consented)).toBeUndefined();
  });
});

describe("importantDatesComingUp and whenItComesUp", () => {
  const leapDayBirthday = {
    importantDate: {
      id: ImportantDateId.parse("3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f"),
      kind: "birthday",
      title: "Sam",
      month: 2,
      day: 29,
      leadTimeDays: 14,
    },
    on: "2027-02-28",
  } as const;
  const withDates: AgendaView = {
    ...sundayEvening,
    sections: [...sundayEvening.sections, { kind: "important-dates", importantDates: [leapDayBirthday] }],
  };
  const t = (key: string, params?: Record<string, string | number>) =>
    `${key}${params ? JSON.stringify(params) : ""}`;

  it("finds the Agenda's upcoming dates", () => {
    expect(importantDatesComingUp(withDates)).toEqual([leapDayBirthday]);
    expect(importantDatesComingUp(sundayEvening)).toEqual([]);
  });

  it("names the kind and the day it actually falls on this time", () => {
    expect(whenItComesUp(leapDayBirthday, "en", t)).toBe(
      'agenda.importantDateOn{"kind":"importantDates.kinds.birthday","day":"Sunday, February 28"}',
    );
  });
});
