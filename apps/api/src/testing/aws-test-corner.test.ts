import { describe, expect, it } from "vitest";
import { decideTestCorner } from "./aws-test-corner";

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
