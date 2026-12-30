export type TestCornerDecision = { readonly kind: "run" } | { readonly kind: "refuse"; readonly reason: string };

const NAME_TERRAFORM_GIVES = /^lk-tests-[0-9a-f]{26}$/;

const runOnlyIf = (isTestOnly: boolean, reason: string): TestCornerDecision =>
  isTestOnly ? { kind: "run" } : { kind: "refuse", reason };

export const decideTestCorner = (bucket: string): TestCornerDecision =>
  runOnlyIf(
    NAME_TERRAFORM_GIVES.test(bucket),
    "LOVEKEEP_AWS_TEST_BUCKET must name a test bucket exactly: lk-tests- and the 26 characters Terraform adds",
  );

const isTestQueue = (url: string, name: string) =>
  /^https:\/\/sqs\.[a-z0-9-]+\.amazonaws\.com\/\d{12}\/[^/?#]+$/.test(url) && url.split("/").at(-1) === name;

export const decideTestQueues = (urls: { readonly work: string; readonly deadLetters: string }): TestCornerDecision => {
  const work = runOnlyIf(
    isTestQueue(urls.work, "lovekeep-work-tests"),
    "LOVEKEEP_AWS_TEST_QUEUE_URL must be the https URL of the queue named exactly lovekeep-work-tests",
  );
  if (work.kind === "refuse") return work;
  return runOnlyIf(
    isTestQueue(urls.deadLetters, "lovekeep-work-dead-letters-tests"),
    "LOVEKEEP_AWS_TEST_DEAD_LETTER_QUEUE_URL must be the https URL of the queue named exactly lovekeep-work-dead-letters-tests",
  );
};

export const decideLiveQueueTests = (settings: {
  readonly region: string;
  readonly work: string;
  readonly deadLetters: string;
}): TestCornerDecision | { readonly kind: "skip" } => {
  if (settings.work === "" && settings.deadLetters === "") return { kind: "skip" };
  const queues = decideTestQueues(settings);
  if (queues.kind === "refuse") return queues;
  return runOnlyIf(settings.region !== "", "AWS_REGION must be set too, or the queue tests can't run");
};
