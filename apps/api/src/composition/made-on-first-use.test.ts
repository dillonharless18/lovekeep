import { describe, expect, it } from "vitest";
import { madeOnFirstUse } from "./made-on-first-use";

const counting = () => {
  const made: number[] = [];
  return { made, lazily: madeOnFirstUse(() => made.push(made.length + 1)) };
};

describe("madeOnFirstUse", () => {
  it("makes nothing until it is first used", () => {
    const { made } = counting();
    expect(made).toEqual([]);
  });

  it("makes once and hands back the same value on every use", () => {
    const { made, lazily } = counting();
    expect([lazily.get(), lazily.get()]).toEqual([1, 1]);
    expect(made).toEqual([1]);
  });

  it("skips the closing step when it was never made", async () => {
    const { lazily } = counting();
    const closed: number[] = [];
    await lazily.ifMade(async (value) => void closed.push(value));
    expect(closed).toEqual([]);
  });

  it("runs the closing step on what it made", async () => {
    const { lazily } = counting();
    lazily.get();
    const closed: number[] = [];
    await lazily.ifMade(async (value) => void closed.push(value));
    expect(closed).toEqual([1]);
  });
});
