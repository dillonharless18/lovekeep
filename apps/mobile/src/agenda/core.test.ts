import { err, MemberId, ok, TopicId, type AgendaView } from "@kin/shared";
import { agendaMeetingLine, newTopicsIn, privateTopicsHint, screenAfterLoading } from "./core";

const weekendAway = {
  id: TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
  text: "Plan a weekend away",
  private: false,
  author: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
};

const sundayEvening: AgendaView = {
  meeting: { kind: "scheduled", startsAt: "2026-11-23T00:00:00.000Z", timeZone: "America/New_York" },
  sections: [{ kind: "new-topics", topics: [weekendAway] }],
};

describe("screenAfterLoading", () => {
  it("shows the loaded Agenda", () => {
    expect(screenAfterLoading(ok(sundayEvening))).toEqual({ kind: "loaded", agenda: sundayEvening });
  });

  it("offers a retry when Kin can't be reached", () => {
    expect(screenAfterLoading(err("unreachable"))).toEqual({ kind: "unreachable" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(screenAfterLoading(err(error))).toBeUndefined();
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
    [{ kind: "in-progress", startedAt: "2026-11-20T09:00:00.000Z" }, "agenda.inProgress"],
    [{ kind: "unscheduled" }, "agenda.unscheduled"],
  ] as const)("names a Meeting that is %o", (meeting, key) => {
    expect(agendaMeetingLine(meeting, "en")).toEqual({ key });
  });
});

describe("newTopicsIn", () => {
  it("finds the new Topics section", () => {
    expect(newTopicsIn(sundayEvening)).toEqual([weekendAway]);
  });
});

describe("privateTopicsHint", () => {
  it("says Private Topics appear at the start, and once it's under way that later ones wait", () => {
    const inProgress: AgendaView = {
      ...sundayEvening,
      meeting: { kind: "in-progress", startedAt: "2026-11-20T09:00:00.000Z" },
    };

    expect(privateTopicsHint(sundayEvening)).toBe("agenda.privateHintBefore");
    expect(privateTopicsHint(inProgress)).toBe("agenda.privateHintDuring");
  });
});
