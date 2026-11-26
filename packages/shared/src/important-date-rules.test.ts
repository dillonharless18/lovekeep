import { describe, expect, it } from "vitest";
import { nextOccurrence, UPCOMING_IMPORTANT_DATES_DAYS, upcomingImportantDates } from "./important-date-rules";

const today = "2026-11-21";

describe("nextOccurrence", () => {
  it.each(["birthday", "anniversary"] as const)("puts a %s later this year on this year", (kind) => {
    expect(nextOccurrence({ kind, month: 12, day: 3 }, today)).toBe("2026-12-03");
  });

  it("puts a birthday that's already been this year on next year", () => {
    expect(nextOccurrence({ kind: "birthday", month: 3, day: 3 }, today)).toBe("2027-03-03");
  });

  it("puts a birthday that falls today on today", () => {
    expect(nextOccurrence({ kind: "birthday", month: 11, day: 21 }, today)).toBe(today);
  });

  it("repeats a birthday whatever year it started in", () => {
    expect(nextOccurrence({ kind: "birthday", month: 3, day: 3, year: 1958 }, today)).toBe(
      "2027-03-03",
    );
  });

  it("starts an anniversary no earlier than its first year", () => {
    expect(nextOccurrence({ kind: "anniversary", month: 6, day: 12, year: 2028 }, today)).toBe(
      "2028-06-12",
    );
  });

  it("holds a 29 February birthday on 28 February in a common year", () => {
    expect(nextOccurrence({ kind: "birthday", month: 2, day: 29 }, today)).toBe("2027-02-28");
  });

  it("holds a 29 February birthday on the day itself in a leap year", () => {
    expect(nextOccurrence({ kind: "birthday", month: 2, day: 29 }, "2027-11-21")).toBe(
      "2028-02-29",
    );
  });

  it("moves to next year once a common year's 28 February has passed", () => {
    expect(nextOccurrence({ kind: "birthday", month: 2, day: 29 }, "2027-03-01")).toBe(
      "2028-02-29",
    );
  });

  it("holds a custom date once, on its own day", () => {
    const moveIn = { kind: "custom", month: 1, day: 9, year: 2027 } as const;

    expect(nextOccurrence(moveIn, today)).toBe("2027-01-09");
    expect(nextOccurrence(moveIn, "2027-01-09")).toBe("2027-01-09");
    expect(nextOccurrence(moveIn, "2027-01-10")).toBeUndefined();
  });
});

describe("upcomingImportantDates", () => {
  const mom = { kind: "birthday", month: 12, day: 3 } as const;
  const wedding = { kind: "anniversary", month: 11, day: 21, year: 2019 } as const;
  const movingDay = { kind: "custom", month: 12, day: 19, year: 2026 } as const;
  const passedTrip = { kind: "custom", month: 11, day: 1, year: 2026 } as const;
  const dad = { kind: "birthday", month: 12, day: 20 } as const;

  it("lists the dates falling within four weeks, today included, soonest first", () => {
    expect(UPCOMING_IMPORTANT_DATES_DAYS).toBe(28);
    expect(upcomingImportantDates([movingDay, mom, wedding, dad, passedTrip], today)).toEqual([
      { importantDate: wedding, on: "2026-11-21" },
      { importantDate: mom, on: "2026-12-03" },
      { importantDate: movingDay, on: "2026-12-19" },
    ]);
  });

  it("gives a 29 February birthday the day it falls on that year", () => {
    const leapDay = { kind: "birthday", month: 2, day: 29 } as const;

    expect(upcomingImportantDates([leapDay], "2027-02-10")).toEqual([{ importantDate: leapDay, on: "2027-02-28" }]);
  });
});
