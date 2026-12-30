import { describe, expect, it } from "vitest";
import { decideTestCorner } from "./aws-test-corner";

describe("the live AWS tests' guard", () => {
  it("lets them run against a test bucket", () => {
    expect(decideTestCorner("lk-tests-20261230190649123400000001")).toEqual({ kind: "run" });
  });

  it.each([
    "lk-private-20261230190649123400000001",
    "lk-tests-",
    "lk-tests-20261230190649123400000001 ",
    "lk-tests-abcdefghijklmnopqrstuvwxyz1234-s3alias",
  ])("refuses the bucket '%s', saying which setting is wrong", (bucket) => {
    expect(decideTestCorner(bucket)).toMatchObject({ kind: "refuse", reason: expect.stringContaining("LOVEKEEP_AWS_TEST_BUCKET") });
  });
});
