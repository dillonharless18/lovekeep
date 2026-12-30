import { describe, expect, it } from "vitest";
import { decideLiveQueueTests, decideTestCorner, decideTestQueues } from "./aws-test-corner";

describe("the live AWS tests' guard", () => {
  it("lets them run against a test bucket", () => {
    expect(decideTestCorner("lk-tests-0f3a9c5e7b1d2486ace0135792")).toEqual({ kind: "run" });
  });

  it.each([
    "lk-private-0f3a9c5e7b1d2486ace0135792",
    "lk-tests-",
    "lk-tests-0f3a9c5e7b1d2486ace0135792 ",
    "lk-tests-0f3a9c5e7b1d2486ace013579",
    "lk-tests-0f3a9c5e7b1d2486ace01357924",
    "lk-tests-abcdefghijklmnopqrstuvwxyz1234-s3alias",
  ])("refuses the bucket '%s', saying which setting is wrong", (bucket) => {
    expect(decideTestCorner(bucket)).toMatchObject({ kind: "refuse", reason: expect.stringContaining("LOVEKEEP_AWS_TEST_BUCKET") });
  });
});

describe("the live AWS tests' guard on the queues", () => {
  const queueUrl = (name: string) => `https://sqs.us-east-1.amazonaws.com/123456789012/${name}`;
  const testQueues = { work: queueUrl("lovekeep-work-tests"), deadLetters: queueUrl("lovekeep-work-dead-letters-tests") };

  it("lets them run against the two test queues", () => {
    expect(decideTestQueues(testQueues)).toEqual({ kind: "run" });
  });

  it.each([
    "",
    "lovekeep-work-tests",
    queueUrl("lovekeep-work"),
    queueUrl("lovekeep-work-dead-letters-tests"),
    queueUrl("other-tests"),
    queueUrl("my-lovekeep-work-tests"),
    queueUrl("lovekeep-work-tests/"),
    queueUrl("lovekeep-work-tests?Action=SendMessage"),
    queueUrl("lovekeep-work?/lovekeep-work-tests"),
    queueUrl("lovekeep-work#/lovekeep-work-tests"),
    queueUrl("lovekeep-work-tests\n"),
    testQueues.work.replace("https", "http"),
    testQueues.work.replace("amazonaws.com", "example.com"),
  ])("refuses the queue '%s', saying which setting is wrong and not repeating the account", (work) => {
    const decision = decideTestQueues({ ...testQueues, work });

    expect(decision).toMatchObject({ kind: "refuse", reason: expect.stringContaining("LOVEKEEP_AWS_TEST_QUEUE_URL") });
    expect(decision).not.toMatchObject({ reason: expect.stringContaining("123456789012") });
  });

  it.each([
    "",
    queueUrl("lovekeep-work-dead-letters"),
    queueUrl("lovekeep-work-tests"),
    queueUrl("other-tests"),
    queueUrl("lovekeep-work-dead-letters-tests/"),
    queueUrl("lovekeep-work-dead-letters-tests?x=1"),
  ])("refuses the dead-letter queue '%s'", (deadLetters) => {
    expect(decideTestQueues({ ...testQueues, deadLetters })).toMatchObject({
      kind: "refuse",
      reason: expect.stringContaining("LOVEKEEP_AWS_TEST_DEAD_LETTER_QUEUE_URL"),
    });
  });

  describe("whether the live queue tests run", () => {
    const settings = { ...testQueues, region: "us-east-1" };

    it("runs them with every setting, and skips them with neither queue, though the region is set for the audio tests", () => {
      expect(decideLiveQueueTests(settings)).toEqual({ kind: "run" });
      expect(decideLiveQueueTests({ ...settings, work: "", deadLetters: "" })).toEqual({ kind: "skip" });
      expect(decideLiveQueueTests({ region: "", work: "", deadLetters: "" })).toEqual({ kind: "skip" });
    });

    it.each([
      ["without AWS_REGION", "AWS_REGION", { region: "" }],
      ["without the work queue", "LOVEKEEP_AWS_TEST_QUEUE_URL", { work: "" }],
      ["without the dead-letter queue", "LOVEKEEP_AWS_TEST_DEAD_LETTER_QUEUE_URL", { deadLetters: "" }],
      ["on the app's own work queue", "LOVEKEEP_AWS_TEST_QUEUE_URL", { work: queueUrl("lovekeep-work") }],
    ])("refuses to start %s", (_, setting, change) => {
      expect(decideLiveQueueTests({ ...settings, ...change })).toMatchObject({ kind: "refuse", reason: expect.stringContaining(setting) });
    });
  });
});
