import type { MeterBars } from "../ui/core";

export const LEVEL_METER_BARS = 8;

export const METER_SAMPLE_MILLISECONDS = 150;

const METER_FLOOR_DECIBELS = -60;

export const levelFraction = (decibels: number): number =>
  Math.min(1, Math.max(0, (decibels - METER_FLOOR_DECIBELS) / -METER_FLOOR_DECIBELS));

export const meterAfter = (bars: MeterBars, decibels: number | undefined): MeterBars => {
  if (decibels === undefined) return bars.length === 0 ? bars : [];
  return [...bars, levelFraction(decibels)].slice(-LEVEL_METER_BARS);
};
