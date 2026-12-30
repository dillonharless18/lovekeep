import type { MeetingAnalyzer } from "../ports";
import { decideEvaluatedModel, type EvaluatedModel } from "./evaluated-model";
import { evaluationMeetings } from "./meetings";
import { reportOn, scoreAnalysis, scoreWithoutAnalysis, totalOf, type EvaluationMeeting, type Score } from "./score";

type Attempt = { readonly id: string; readonly isAnalyzed: boolean; readonly score: Score };

type EvaluationRun =
  | { readonly kind: "refused"; readonly reason: string }
  | { readonly kind: "scored"; readonly isComplete: boolean; readonly lines: readonly string[] };

const attempt = async (analyzer: MeetingAnalyzer, meeting: EvaluationMeeting): Promise<Attempt> => {
  const withoutAnalysis = (reason: string) => ({ id: meeting.id, isAnalyzed: false, score: scoreWithoutAnalysis(meeting, reason) });
  try {
    const analyzed = await analyzer.analyze(meeting.request);
    return analyzed.ok ? { id: meeting.id, isAnalyzed: true, score: scoreAnalysis(meeting, analyzed.value) } : withoutAnalysis(analyzed.error);
  } catch (error) {
    return withoutAnalysis(error instanceof Error ? error.name : "UnknownError");
  }
};

export const runEvaluationCommand = async (
  env: Readonly<Record<string, string | undefined>>,
  makeAnalyzer: (model: EvaluatedModel) => MeetingAnalyzer,
): Promise<EvaluationRun> => {
  const decision = decideEvaluatedModel(env);
  if (decision.kind === "refuse") return { kind: "refused", reason: decision.reason };
  const analyzer = makeAnalyzer(decision.model);
  const attempts: Attempt[] = [];
  for (const meeting of evaluationMeetings) attempts.push(await attempt(analyzer, meeting));
  return {
    kind: "scored",
    isComplete: attempts.every(({ isAnalyzed }) => isAnalyzed),
    lines: [
      `Model: ${decision.model.modelId}`,
      ...attempts.flatMap(({ id, score }) => reportOn(id, score)),
      ...reportOn("Total", totalOf(attempts.map(({ score }) => score))),
    ],
  };
};
