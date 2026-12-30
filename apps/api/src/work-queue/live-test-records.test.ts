import { expect, it } from "vitest";
import { lateFinishRecord, lateLetGoRecord } from "./live-test-records";

it.each([
  [{ kind: "answered", answer: "accepted", isExposed: true, isLeaseOver: false }, "accepted; the message was exposed"],
  [{ kind: "answered", answer: "refused as X", isExposed: false, isLeaseOver: false }, "refused as X; the message stayed hidden"],
  [{ kind: "answered", answer: "accepted", isExposed: true, isLeaseOver: true }, "accepted; inconclusive, the second lease ran out"],
  [{ kind: "not-tried" }, "inconclusive, a take brought nothing"],
] as const)("records a late letGo seen as %j", (seen, line) => {
  expect(lateLetGoRecord(seen)).toBe(`Late letGo: ${line}`);
});

it.each([
  [{ kind: "answered", answer: "accepted", isStillThere: false }, "accepted; no later take brought the message"],
  [{ kind: "answered", answer: "refused as X", isStillThere: true }, "refused as X; the message was still there"],
  [{ kind: "not-tried" }, "inconclusive, the first take brought nothing"],
] as const)("records a late finish seen as %j", (seen, line) => {
  expect(lateFinishRecord(seen)).toBe(`Late finish: ${line}`);
});
