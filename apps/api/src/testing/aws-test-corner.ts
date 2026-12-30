export type TestCornerDecision = { readonly kind: "run" } | { readonly kind: "refuse"; readonly reason: string };

const NAME_TERRAFORM_GIVES = /^lk-tests-[0-9a-f]{26}$/;

const runOnlyIf = (isTestOnly: boolean, reason: string): TestCornerDecision =>
  isTestOnly ? { kind: "run" } : { kind: "refuse", reason };

export const decideTestCorner = (bucket: string): TestCornerDecision =>
  runOnlyIf(
    NAME_TERRAFORM_GIVES.test(bucket),
    "LOVEKEEP_AWS_TEST_BUCKET must name a test bucket exactly: lk-tests- and the 26 characters Terraform adds",
  );
