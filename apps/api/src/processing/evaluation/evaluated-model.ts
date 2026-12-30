export type EvaluatedModel = { readonly region: string; readonly modelId: string };

type EvaluatedModelDecision =
  | { readonly kind: "ask"; readonly model: EvaluatedModel }
  | { readonly kind: "refuse"; readonly reason: string };

export const decideEvaluatedModel = (env: Readonly<Record<string, string | undefined>>): EvaluatedModelDecision => {
  const { LOVEKEEP_AWS_TEST_SUMMARY_MODEL: modelId, AWS_REGION: region } = env;
  return modelId && region
    ? { kind: "ask", model: { region, modelId } }
    : { kind: "refuse", reason: "Nothing was asked of any model: this makes paid calls to Bedrock, so it needs LOVEKEEP_AWS_TEST_SUMMARY_MODEL and AWS_REGION" };
};
