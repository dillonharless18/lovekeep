import type { MeetingAnalysis } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam } from "../testing/households";
import { makeFakeMeetingAnalyzer } from "./fake-meeting-analyzer";
import type { AnalysisRequest } from "./ports";

const request: AnalysisRequest = {
  transcript: { segments: [{ speaker: "Speaker 1", text: "Let's visit Asheville in the spring." }] },
  members: alexAndSam.members.map(({ id, name }) => ({ id, name })),
  language: "en",
  meetingDate: "2026-11-20",
};
const analysis: MeetingAnalysis = {
  decisions: [{ text: "Visit Asheville in the spring" }],
  actionItems: [],
  memories: [{ text: "Wants to visit Asheville", kind: "intention" }],
};

describe("the fake Meeting analyzer", () => {
  it("returns the analysis the test supplies, in the language asked for", async () => {
    const analyzer = makeFakeMeetingAnalyzer();
    analyzer.answers("en", analysis);

    expect(await analyzer.analyze(request)).toEqual({ ok: true, value: analysis });
  });

  it("works the analysis out from the request when the test says how", async () => {
    const analyzer = makeFakeMeetingAnalyzer();
    analyzer.answers("en", ({ meetingDate }) => ({ ...analysis, decisions: [{ text: `Agreed on ${meetingDate}` }] }));

    expect(await analyzer.analyze(request)).toMatchObject({ value: { decisions: [{ text: "Agreed on 2026-11-20" }] } });
  });

  it("fails when no analysis was supplied for the language", async () => {
    const analyzer = makeFakeMeetingAnalyzer();

    expect(await analyzer.analyze(request)).toEqual({ ok: false, error: "analysis-failed" });
  });

  it("fails on request, even with an analysis supplied", async () => {
    const analyzer = makeFakeMeetingAnalyzer();
    analyzer.answers("en", analysis);
    analyzer.fails();

    expect((await analyzer.analyze(request)).ok).toBe(false);
  });

  it("holds each analysis until released", async () => {
    const analyzer = makeFakeMeetingAnalyzer();
    analyzer.answers("en", analysis);
    const release = analyzer.holdAnalyses();
    let answered = false;
    const analyzed = analyzer.analyze(request).then((result) => {
      answered = true;
      return result;
    });
    await Promise.resolve();
    const answeredWhileHeld = answered;

    release();

    expect({ answeredWhileHeld, result: await analyzed }).toEqual({
      answeredWhileHeld: false,
      result: { ok: true, value: analysis },
    });
  });
});
