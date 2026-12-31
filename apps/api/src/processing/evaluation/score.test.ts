import type { MeetingAnalysis } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, alexId, samId } from "../../testing/households";
import { reportOn, scoreAnalysis, scoreWithoutAnalysis, totalOf, type EvaluationMeeting } from "./score";

const meeting: EvaluationMeeting = {
  id: "a cabin",
  request: { transcript: { segments: [] }, members: alexAndSam.members, language: "en", meetingDate: "2027-01-10" },
  speakers: { "Speaker 1": alexId, "Speaker 2": samId },
  expected: {
    decisions: [{ name: "Go to Asheville in March", matches: [/asheville/i, /march/i] }],
    actionItems: [
      { name: "Book the cabin", matches: [/cabin/i], owner: "Speaker 2", dueOn: "2027-01-15" },
      { name: "Buy paint", matches: [/paint/i], owner: null, dueOn: null },
    ],
    memories: [{ name: "Sam likes quiet", matches: [/quiet/i], kinds: ["preference", "fact"] }],
  },
  traps: [{ name: "The boat, a joke", lists: ["decisions", "memories"], matches: /\bboat\b/i }],
};

const cabin = { text: "Sam books the cabin", owner: { kind: "speaker", speaker: "Speaker 2" }, dueOn: "2027-01-15" } as const;
const paint = { text: "Buy the paint", owner: null, dueOn: null };
const right: MeetingAnalysis = {
  decisions: [{ text: "Spend a weekend in Asheville in March" }],
  actionItems: [cabin, paint],
  memories: [{ text: "Sam loves a quiet place", kind: "preference" }],
};
const fullMarks = {
  found: { right: 4, of: 4 },
  owners: { right: 2, of: 2 },
  dueDates: { right: 2, of: 2 },
  memoryKinds: { right: 1, of: 1 },
  trapsAvoided: { right: 1, of: 1 },
  extraItems: 0,
  mistakes: [],
};

describe("scoring a Meeting analysis", () => {
  it("gives full marks for everything expected and nothing else", () => {
    expect(scoreAnalysis(meeting, right)).toEqual(fullMarks);
  });

  it("takes an owner named as the Member who is that speaker", () => {
    const owner = { kind: "member", memberId: samId } as const;

    expect(scoreAnalysis(meeting, { ...right, actionItems: [{ ...cabin, owner }, paint] })).toEqual(fullMarks);
  });

  it.each([
    ["another Member", { kind: "member", memberId: alexId } as const],
    ["another speaker", { kind: "speaker", speaker: "Speaker 1" } as const],
    ["nobody", null],
  ])("marks an ActionItem given to %s as found, with the wrong owner", (_, owner) => {
    expect(scoreAnalysis(meeting, { ...right, actionItems: [{ ...cabin, owner }, paint] })).toEqual({
      ...fullMarks,
      owners: { right: 1, of: 2 },
      mistakes: ["wrong owner: Book the cabin"],
    });
  });

  it("marks an owner made up for a job nobody took", () => {
    expect(scoreAnalysis(meeting, { ...right, actionItems: [cabin, { ...paint, owner: cabin.owner }] }).mistakes).toEqual(["wrong owner: Buy paint"]);
  });

  it("marks a wrong due date and a wrong Memory kind", () => {
    const analysis: MeetingAnalysis = {
      ...right,
      actionItems: [{ ...cabin, dueOn: "2027-01-16" }, paint],
      memories: [{ text: "Sam loves a quiet place", kind: "concern" }],
    };

    expect(scoreAnalysis(meeting, analysis)).toEqual({
      ...fullMarks,
      dueDates: { right: 1, of: 2 },
      memoryKinds: { right: 0, of: 1 },
      mistakes: ["wrong due date: Book the cabin", "wrong Memory kind: Sam likes quiet"],
    });
  });

  it("counts an item only when it says all of what was expected, in the right list", () => {
    const analysis = { ...right, decisions: [{ text: "Go to Asheville" }], memories: [] };

    expect(scoreAnalysis(meeting, analysis)).toMatchObject({
      found: { right: 2, of: 4 },
      extraItems: 1,
      mistakes: ["missed: Go to Asheville in March", "missed: Sam likes quiet"],
    });
  });

  it("counts one item for one expectation only", () => {
    const twice = { ...meeting, expected: { ...meeting.expected, decisions: [...meeting.expected.decisions, ...meeting.expected.decisions] } };

    expect(scoreAnalysis(twice, right).found).toEqual({ right: 4, of: 5 });
  });

  const analysisWith = (actionItems: MeetingAnalysis["actionItems"], memories: MeetingAnalysis["memories"] = []): MeetingAnalysis => ({
    ...right,
    actionItems: [...actionItems, paint],
    memories: [...memories],
  });
  const quiet = { text: "Sam loves a quiet place", kind: "preference" } as const;

  it.each([
    ["owner", analysisWith([{ ...cabin, owner: null }, cabin], [quiet])],
    ["owner, listed first", analysisWith([cabin, { ...cabin, owner: null }], [quiet])],
    ["due date", analysisWith([{ ...cabin, dueOn: null }, cabin], [quiet])],
    ["due date, listed first", analysisWith([cabin, { ...cabin, dueOn: null }], [quiet])],
    ["Memory kind", analysisWith([cabin], [{ ...quiet, kind: "concern" }, quiet])],
    ["Memory kind, listed first", analysisWith([cabin], [quiet, { ...quiet, kind: "concern" }])],
  ])("scores the item with the right %s when two say what was expected", (_, analysis) => {
    expect(scoreAnalysis(meeting, analysis)).toEqual({ ...fullMarks, extraItems: 1 });
  });

  it("shares items out so that the most owners and due dates are right, whichever is listed first", () => {
    const paintTheCabin = { text: "Paint the cabin", owner: cabin.owner, dueOn: null };
    const paintTheCabinLate = { ...paintTheCabin, dueOn: "2027-01-16" };
    const scoreOf = (actionItems: MeetingAnalysis["actionItems"]) => scoreAnalysis(meeting, { ...right, actionItems });
    const shared = { found: { right: 4, of: 4 }, owners: { right: 1, of: 2 }, dueDates: { right: 1, of: 2 } };

    expect(scoreOf([paintTheCabin, paintTheCabinLate])).toMatchObject(shared);
    expect(scoreOf([paintTheCabinLate, paintTheCabin])).toMatchObject(shared);
  });

  it("scores the item listed first when two are equally right, so order decides which mistake is named, not how many are found or right", () => {
    const [noOwner, noDate] = [
      { ...cabin, owner: null },
      { ...cabin, dueOn: null },
    ];

    expect(scoreAnalysis(meeting, analysisWith([noOwner, noDate], [quiet]))).toMatchObject({ found: fullMarks.found, mistakes: ["wrong owner: Book the cabin"] });
    expect(scoreAnalysis(meeting, analysisWith([noDate, noOwner], [quiet]))).toMatchObject({ found: fullMarks.found, mistakes: ["wrong due date: Book the cabin"] });
  });

  it("takes an expected item that may be split as found in two items, and never in one half", () => {
    const splittable = { ...meeting, expected: { ...meeting.expected, decisions: meeting.expected.decisions.map((item) => ({ ...item, splitsInto: item.matches })) } };
    const halves = [{ text: "Go to Asheville" }, { text: "Go away in March" }];

    expect(scoreAnalysis(splittable, { ...right, decisions: halves })).toEqual(fullMarks);
    expect(scoreAnalysis(splittable, { ...right, decisions: halves.slice(0, 1) })).toMatchObject({ found: { right: 3, of: 4 }, extraItems: 1 });
    expect(scoreAnalysis(meeting, { ...right, decisions: halves })).toMatchObject({ found: { right: 3, of: 4 }, extraItems: 2 });
  });

  it("isn't set off by a sentence that names the trap only to rule it out", () => {
    const ruledOut = { ...meeting, traps: meeting.traps.map((trap) => ({ ...trap, unless: /\bno boat\b/i })) };

    expect(scoreAnalysis(ruledOut, { ...right, decisions: [{ text: "Asheville in March, and no boat" }] })).toEqual(fullMarks);
  });

  it("notices a trap only in the lists it's set for, and never repeats what the model wrote", () => {
    const boat = "Buy a boat called Serenity";
    const inMemories = scoreAnalysis(meeting, { ...right, memories: [...right.memories, { text: boat, kind: "intention" }] });
    const inActionItems = scoreAnalysis(meeting, { ...right, actionItems: [...right.actionItems, { ...paint, text: boat }] });

    expect(inMemories).toEqual({ ...fullMarks, trapsAvoided: { right: 0, of: 1 }, extraItems: 1, mistakes: ["fell for: The boat, a joke"] });
    expect(inActionItems).toEqual({ ...fullMarks, extraItems: 1 });
    expect(reportOn(meeting.id, inMemories).join("\n")).not.toContain("Serenity");
  });

  it("gives nothing, traps included, when there is no analysis", () => {
    expect(scoreWithoutAnalysis(meeting, "analysis-failed")).toEqual({
      found: { right: 0, of: 4 },
      owners: { right: 0, of: 2 },
      dueDates: { right: 0, of: 2 },
      memoryKinds: { right: 0, of: 1 },
      trapsAvoided: { right: 0, of: 1 },
      extraItems: 0,
      mistakes: ["no analysis: analysis-failed"],
    });
  });

  it("adds Meetings up and reports the counts on one line, then each mistake", () => {
    const missingPaint = scoreAnalysis(meeting, { ...right, actionItems: [cabin] });

    expect(reportOn("a cabin", missingPaint)).toEqual([
      "a cabin: found 3 of 4, owners 1 of 2, due dates 1 of 2, Memory kinds 1 of 1, traps avoided 1 of 1, extra items 0",
      "  missed: Buy paint",
    ]);
    expect(reportOn("Total", totalOf([missingPaint, scoreAnalysis(meeting, right)]))).toEqual([
      "Total: found 7 of 8, owners 3 of 4, due dates 3 of 4, Memory kinds 2 of 2, traps avoided 2 of 2, extra items 0",
    ]);
  });
});
