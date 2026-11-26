import { describe, expect, it } from "vitest";
import { AgendaViewWithLaterSections } from "./agenda";

const unscheduled = { kind: "unscheduled" } as const;
const noNewTopics = { kind: "new-topics", topics: [] } as const;

describe("AgendaViewWithLaterSections", () => {
  it("drops a section of a kind this build doesn't know", () => {
    expect(
      AgendaViewWithLaterSections.parse({
        meeting: unscheduled,
        sections: [noNewTopics, { kind: "resurfaced-memories", memories: [] }],
      }),
    ).toEqual({ meeting: unscheduled, sections: [noNewTopics] });
  });

  it("reads a Meeting of a kind this build doesn't know as unscheduled", () => {
    expect(
      AgendaViewWithLaterSections.parse({ meeting: { kind: "paused", since: "2026-11-20T09:00:00.000Z" }, sections: [] }),
    ).toEqual({ meeting: unscheduled, sections: [] });
  });

  it("refuses a Meeting of a known kind that is malformed", () => {
    expect(
      AgendaViewWithLaterSections.safeParse({ meeting: { kind: "scheduled", startsAt: "soon" }, sections: [] }).success,
    ).toBe(false);
  });

  it.each([[null], ["x"], [{}], [[]], [{ kind: 5 }]])("refuses %j as a Meeting, as it has no string kind", (meeting) => {
    expect(AgendaViewWithLaterSections.safeParse({ meeting, sections: [] }).success).toBe(false);
  });

  it.each([[null], ["x"], [{}], [{ kind: 5 }]])("refuses %j as a section, as it has no string kind", (section) => {
    expect(
      AgendaViewWithLaterSections.safeParse({ meeting: unscheduled, sections: [noNewTopics, section] }).success,
    ).toBe(false);
  });

  it("refuses a section of a known kind that is malformed", () => {
    expect(
      AgendaViewWithLaterSections.safeParse({ meeting: unscheduled, sections: [{ kind: "new-topics" }] }).success,
    ).toBe(false);
  });
});
