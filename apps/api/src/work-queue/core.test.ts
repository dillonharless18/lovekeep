import { describe, expect, it } from "vitest";
import {
  decideAfterTake,
  decideRunStep,
  failuresAfter,
  leaseAfterAsking,
  leaseOnTaking,
  type RunState,
} from "./core";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const taken = new Date("2026-11-20T17:00:00.000Z");
const after = (ms: number) => new Date(taken.getTime() + ms);
const terms = { leaseSeconds: 300, waitSeconds: 10, longestRunMs: 60 * MINUTE, stopWithinMs: 15 * SECOND };
const held = { message: "a message", receipt: "receipt-1" };

describe("what follows asking for the next message", () => {
  it("runs a message, asks again after none, and lets go of one that came after the stop", () => {
    expect(decideAfterTake({ answer: { kind: "held", held }, failuresInARow: 0, isStopping: false })).toEqual({ kind: "run", held });
    expect(decideAfterTake({ answer: { kind: "nothing" }, failuresInARow: 0, isStopping: false })).toEqual({ kind: "ask-again" });
    expect(decideAfterTake({ answer: { kind: "held", held }, failuresInARow: 0, isStopping: true })).toEqual({ kind: "let-go", held });
  });

  it.each([
    [1, 1],
    [2, 2],
    [6, 32],
    [7, 60],
    [5_000, 60],
  ])("backs off after %d failures in a row for %d seconds", (failuresInARow, seconds) => {
    expect(decideAfterTake({ answer: { kind: "failed" }, failuresInARow, isStopping: false })).toEqual({
      kind: "back-off",
      ms: seconds * SECOND,
    });
  });
});

it("counts failures in a row, starting again after any answer", () => {
  expect(failuresAfter({ kind: "failed" }, 0)).toBe(1);
  expect(failuresAfter({ kind: "failed" }, 4)).toBe(5);
  expect(failuresAfter({ kind: "nothing" }, 4)).toBe(0);
  expect(failuresAfter({ kind: "held", held }, 4)).toBe(0);
});

describe("what a run does next", () => {
  const stepAt = (now: Date, state: Partial<RunState> = {}) =>
    decideRunStep({ lease: leaseOnTaking(taken, terms), stoppingSince: undefined, outcome: undefined, terms, ...state, now });

  const leaseAfter = (isExtended: boolean, askedAt: Date, now = askedAt) =>
    leaseAfterAsking({ lease: leaseOnTaking(taken, terms), isExtended, askedAt, now, terms });

  it("waits until half its lease is left, then extends it", () => {
    expect(stepAt(taken)).toEqual({ kind: "wait", ms: 150 * SECOND });
    expect(stepAt(after(149 * SECOND))).toEqual({ kind: "wait", ms: SECOND });
    expect(stepAt(after(150 * SECOND))).toEqual({ kind: "extend" });
  });

  it("counts an extension from when it was asked for", () => {
    const lease = leaseAfter(true, after(150 * SECOND), after(151 * SECOND));

    expect(stepAt(after(152 * SECOND), { lease })).toEqual({ kind: "wait", ms: 148 * SECOND });
  });

  it("tries a rejected extension again after half of what is left, and never in a tight loop", () => {
    const rejectedAt = after(160 * SECOND);

    expect(stepAt(rejectedAt, { lease: leaseAfter(false, after(150 * SECOND), rejectedAt) })).toEqual({ kind: "wait", ms: 70 * SECOND });
    expect(stepAt(after(299_500), { lease: leaseAfter(false, after(299_500)) })).toEqual({ kind: "wait", ms: 500 });
  });

  it("stops extending a lease that has run out, and waits for the job until its longest run", () => {
    expect(stepAt(after(5 * MINUTE))).toEqual({ kind: "wait", ms: 55 * MINUTE });
  });

  it("finishes a job that succeeded within its lease, and leaves one whose lease has run out", () => {
    const outcome = { kind: "succeeded" } as const;

    expect(stepAt(after(MINUTE), { outcome })).toEqual({ kind: "finish" });
    expect(stepAt(after(5 * MINUTE), { outcome })).toEqual({ kind: "leave", line: "Job done after its lease ran out" });
  });

  it("gives up on a job at its longest run", () => {
    const lease = leaseAfter(true, after(58 * MINUTE));

    expect(stepAt(after(59 * MINUTE), { lease })).toEqual({ kind: "wait", ms: MINUTE });
    expect(stepAt(after(60 * MINUTE), { lease })).toEqual({ kind: "leave", line: "Job left: it ran too long" });
  });

  it("when stopping, gives a running job a short while to end, then leaves it", () => {
    const stoppingSince = after(MINUTE);

    expect(stepAt(after(MINUTE), { stoppingSince })).toEqual({ kind: "wait", ms: 15 * SECOND });
    expect(stepAt(after(MINUTE + 5 * SECOND), { stoppingSince, outcome: { kind: "succeeded" } })).toEqual({ kind: "finish" });
    expect(stepAt(after(MINUTE + 15 * SECOND), { stoppingSince })).toEqual({ kind: "leave", line: "Job left unfinished to stop" });
  });
});
