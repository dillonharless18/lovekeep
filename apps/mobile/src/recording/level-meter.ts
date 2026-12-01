export const LEVEL_METER_BARS = 8;

const METER_FLOOR_DECIBELS = -60;

export type LevelMeter = readonly number[];

export const levelFraction = (decibels: number): number =>
  Math.min(1, Math.max(0, (decibels - METER_FLOOR_DECIBELS) / -METER_FLOOR_DECIBELS));

export const meterAfter = (meter: LevelMeter, decibels: number | undefined): LevelMeter =>
  decibels === undefined ? meter : [...meter, levelFraction(decibels)].slice(-LEVEL_METER_BARS);
