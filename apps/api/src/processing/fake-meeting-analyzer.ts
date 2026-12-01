import { err, ok, type Language, type MeetingAnalysis } from "@kin/shared";
import type { MeetingAnalyzer } from "./ports";

export const makeFakeMeetingAnalyzer = () => {
  let analyses: ReadonlyMap<Language, MeetingAnalysis> = new Map();
  let failing = false;

  const analyzer: MeetingAnalyzer = {
    analyze: async ({ language }) => {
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
  };
};

export type FakeMeetingAnalyzer = ReturnType<typeof makeFakeMeetingAnalyzer>;
