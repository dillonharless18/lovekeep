export type TestCornerDecision = { readonly kind: "run" } | { readonly kind: "refuse"; readonly reason: string };

const NAME_TERRAFORM_GIVES = /^lk-tests-\d{18}[0-9a-f]{8}$/;

export const decideTestCorner = (bucket: string): TestCornerDecision =>
  NAME_TERRAFORM_GIVES.test(bucket)
    ? { kind: "run" }
    : { kind: "refuse", reason: "LOVEKEEP_AWS_TEST_BUCKET must name a test bucket exactly: lk-tests- and the 26 characters Terraform adds" };
