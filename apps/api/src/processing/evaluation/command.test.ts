import { MeetingAnalysis, Transcript } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeMeetingAnalyzer } from "../fake-meeting-analyzer";
import type { AnalysisRequest, MeetingAnalyzer } from "../ports";
import { runEvaluationCommand } from "./command";
import { evaluationMeetings } from "./meetings";

const settings = { LOVEKEEP_AWS_TEST_SUMMARY_MODEL: "a-vendor.a-model", AWS_REGION: "us-east-1" };

const expectedNotesFor = (request: AnalysisRequest): MeetingAnalysis => {
  const meeting = evaluationMeetings.find(({ request: { transcript } }) => transcript === request.transcript);
  if (!meeting) throw new Error("Not one of the evaluation's Meetings");
  const { decisions, actionItems, memories } = meeting.expected;
  return MeetingAnalysis.parse({
    decisions: decisions.map(({ name }) => ({ text: name })),
    actionItems: actionItems.map(({ name, owner, dueOn }) => ({ text: name, owner: owner && { kind: "speaker", speaker: owner }, dueOn })),
    memories: memories.map(({ name, kinds }) => ({ text: name, kind: kinds[0] })),
  });
};

const scoredRunOf = async (analyzer: MeetingAnalyzer) => {
  const run = await runEvaluationCommand(settings, () => analyzer);
  if (run.kind !== "scored") throw new Error("Refused to run");
  return run;
};

describe("the evaluation's Meetings", () => {
  it.each(evaluationMeetings)("$id: is a Transcript whose expected owners all speak", ({ request, expected }) => {
    const { segments } = Transcript.parse(request.transcript);
    const speakers = segments.map(({ speaker }) => speaker);

    expect(new Set(speakers)).toEqual(new Set(["Speaker 1", "Speaker 2"]));
    expect(expected.actionItems.flatMap(({ owner }) => owner ?? []).filter((owner) => !speakers.includes(owner))).toEqual([]);
  });
});

describe("the evaluation command", () => {
  it("gives full marks to an analyzer that finds what each Meeting expects", async () => {
    const analyzer = makeFakeMeetingAnalyzer();
    analyzer.answers("en", expectedNotesFor);

    const { isComplete, lines } = await scoredRunOf(analyzer);

    expect(isComplete).toBe(true);
    expect(lines).toEqual([
      "Model: a-vendor.a-model",
      ...evaluationMeetings.map(({ id }) => expect.stringMatching(new RegExp(`^${id}: .*extra items 0$`))),
      "Total: found 32 of 32, owners 13 of 13, due dates 13 of 13, Memory kinds 10 of 10, traps avoided 17 of 17, extra items 0",
    ]);
  });

  it("scores the other Meetings when one can't be analyzed, naming the error and repeating none of its message", async () => {
    const analyzer = makeFakeMeetingAnalyzer();
    analyzer.answers("en", (request) => {
      if (request === evaluationMeetings[0]?.request) throw Object.assign(new Error("not allowed for Alex"), { name: "AccessDeniedException" });
      return expectedNotesFor(request);
    });

    const { isComplete, lines } = await scoredRunOf(analyzer);

    expect(isComplete).toBe(false);
    expect(lines).toContain("  no analysis: AccessDeniedException");
    expect(lines.at(-1)).toMatch(/^Total: found 24 of 32/);
    expect(lines.join("\n")).not.toContain("not allowed");
  });

  it("says so when the analyzer answers failed", async () => {
    const analyzer = makeFakeMeetingAnalyzer();
    analyzer.fails();

    const { isComplete, lines } = await scoredRunOf(analyzer);

    expect(isComplete).toBe(false);
    expect(lines.filter((line) => line === "  no analysis: analysis-failed")).toHaveLength(evaluationMeetings.length);
  });

  it.each([
    ["the model", { AWS_REGION: "us-east-1" }],
    ["the region", { LOVEKEEP_AWS_TEST_SUMMARY_MODEL: "a-vendor.a-model" }],
    ["either setting", { LOVEKEEP_AWS_TEST_SUMMARY_MODEL: "", AWS_REGION: "" }],
  ])("asks no model without %s, and says which settings it needs", async (_, env) => {
    const refused = await runEvaluationCommand(env, () => {
      throw new Error("Made an analyzer");
    });

    expect(refused).toEqual({ kind: "refused", reason: expect.stringContaining("needs LOVEKEEP_AWS_TEST_SUMMARY_MODEL and AWS_REGION") });
  });
});
