import { err, ok, type Language, type MeetingAnalysis } from "@lovekeep/shared";
import { hold } from "../testing/hold";
import type { MeetingAnalyzer } from "./ports";

export const makeFakeMeetingAnalyzer = () => {
  let analyses: ReadonlyMap<Language, MeetingAnalysis> = new Map();
  let failing = false;
  let analysesGate: Promise<void> = Promise.resolve();

  const analyzer: MeetingAnalyzer = {
    analyze: async ({ language }) => {
      await analysesGate;
      const analysis = analyses.get(language);
      if (failing || !analysis) return err("analysis-failed");
      return ok(analysis);
    },
  };

  return {
    ...analyzer,
    answers: (language: Language, analysis: MeetingAnalysis) => {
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
