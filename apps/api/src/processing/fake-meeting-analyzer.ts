import { err, ok, type Language, type MeetingAnalysis } from "@lovekeep/shared";
import { hold } from "../testing/hold";
import type { AnalysisRequest, MeetingAnalyzer } from "./ports";

type SuppliedAnalysis = MeetingAnalysis | ((request: AnalysisRequest) => MeetingAnalysis);

export const makeFakeMeetingAnalyzer = () => {
  let analyses: ReadonlyMap<Language, SuppliedAnalysis> = new Map();
  let failing = false;
  let analysesGate: Promise<void> = Promise.resolve();

  const analyzer: MeetingAnalyzer = {
    analyze: async (request) => {
      await analysesGate;
      const analysis = analyses.get(request.language);
      if (failing || !analysis) return err("analysis-failed");
      return ok(typeof analysis === "function" ? analysis(request) : analysis);
    },
  };

  return {
    ...analyzer,
    answers: (language: Language, analysis: SuppliedAnalysis) => {
      analyses = new Map([...analyses, [language, analysis]]);
    },
    fails: () => {
      failing = true;
    },
    holdAnalyses: () => {
      const held = hold();
      analysesGate = held.released;
      return held.release;
    },
  };
};

export type FakeMeetingAnalyzer = ReturnType<typeof makeFakeMeetingAnalyzer>;
