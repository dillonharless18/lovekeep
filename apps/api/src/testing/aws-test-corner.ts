export type TestCornerDecision = { readonly kind: "run" } | { readonly kind: "refuse"; readonly reason: string };

export const decideTestCorner = (bucket: string): TestCornerDecision =>
  bucket.startsWith("lk-tests-")
    ? { kind: "run" }
    : { kind: "refuse", reason: "LOVEKEEP_AWS_TEST_BUCKET must name a test bucket, starting with lk-tests-" };
