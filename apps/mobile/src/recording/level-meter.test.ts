import { LEVEL_METER_BARS, levelFraction, meterAfter } from "./level-meter";

describe("levelFraction", () => {
  it.each([
    ["full scale", 0, 1],
    ["half way down the meter's range", -30, 0.5],
    ["the meter's floor", -60, 0],
    ["silence below the floor", -160, 0],
    ["a clipped reading above full scale", 3, 1],
  ])("reads %s as %s", (_case, decibels, fraction) => {
    expect(levelFraction(decibels)).toBeCloseTo(fraction);
  });
});

describe("meterAfter", () => {
  it("shows nothing until the recorder reports a level", () => {
    expect(meterAfter([], undefined)).toEqual([]);
  });

  it("adds each reported level as the newest bar", () => {
    expect(meterAfter([0.2], -30)).toEqual([0.2, 0.5]);
  });

  it("clears the bars when a reading reports no level", () => {
    expect(meterAfter([0.2, 0.5], undefined)).toEqual([]);
  });

  it("keeps the very same empty bars while the recorder reports nothing", () => {
    const none: readonly number[] = [];

    expect(meterAfter(none, undefined)).toBe(none);
  });

  it("drops the oldest bar once the meter is full", () => {
    const full = Array.from({ length: LEVEL_METER_BARS }, (_, bar) => bar / LEVEL_METER_BARS);

    const next = meterAfter(full, 0);

    expect(next).toHaveLength(LEVEL_METER_BARS);
    expect(next).toEqual([...full.slice(1), 1]);
  });
});
