import { describe, expect, it } from "vitest";
import {
  formatDateTime,
  formatDayOf,
  formatDayOfYear,
  formatLocalTime,
  formatMonth,
  formatWeekday,
  formatWeekdayAndDay,
  formatWeekdayDayAndTime,
  formatWeekdayDayAndYear,
  onePerLanguage,
} from "./dates";

describe("formatDateTime", () => {
  const meetingStart = new Date("2026-11-03T19:30:00Z");

  it("formats for the language, in the Household's time zone", () => {
    expect(
      formatDateTime(meetingStart, {
        language: "en",
        timeZone: "America/New_York",
      }),
    ).toBe("Tuesday, November 3, 2026 at 2:30 PM");
  });

  it("shows the same instant differently in another time zone", () => {
    expect(
      formatDateTime(meetingStart, {
        language: "en",
        timeZone: "America/Los_Angeles",
      }),
    ).toBe("Tuesday, November 3, 2026 at 11:30 AM");
  });
});

describe("formatWeekday and formatLocalTime", () => {
  it("names the weekday and writes the time the reader's way", () => {
    expect(formatWeekday("tuesday", "en")).toBe("Tuesday");
    expect(formatWeekday("sunday", "en")).toBe("Sunday");
    expect(formatLocalTime("19:05", "en")).toBe("7:05 PM");
  });
});

describe("formatDayOfYear", () => {
  it("names the month and day, and the year when there is one", () => {
    expect(formatDayOfYear({ month: 3, day: 3 }, "en")).toBe("March 3");
    expect(formatDayOfYear({ month: 6, day: 12, year: 2019 }, "en")).toBe("June 12, 2019");
  });

  it("names 29 February without a year", () => {
    expect(formatDayOfYear({ month: 2, day: 29 }, "en")).toBe("February 29");
  });
});

describe("formatMonth", () => {
  it("names the month for the language", () => {
    expect(formatMonth(1, "en")).toBe("January");
    expect(formatMonth(12, "en")).toBe("December");
  });
});

describe("formatWeekdayAndDay", () => {
  it("names the weekday and the day of a local date", () => {
    expect(formatWeekdayAndDay("2027-03-03", "en")).toBe("Wednesday, March 3");
  });
});

describe("formatWeekdayDayAndYear", () => {
  it("names the weekday, the day and the year of a local date", () => {
    expect(formatWeekdayDayAndYear("2027-03-03", "en")).toBe("Wednesday, March 3, 2027");
  });
});

describe("formatDayOf", () => {
  it("names the whole date an instant falls on in its zone, year included", () => {
    expect(formatDayOf(new Date("2026-11-30T00:30:00.000Z"), "America/New_York", "en")).toBe("Sunday, November 29, 2026");
  });
});

describe("formatWeekdayDayAndTime", () => {
  const sundayEveningInNewYork = new Date("2026-11-30T00:30:00.000Z");

  it("names the weekday, day and time of an instant in its zone", () => {
    expect(formatWeekdayDayAndTime(sundayEveningInNewYork, "America/New_York", "en")).toBe(
      "Sunday, November 29 at 7:30 PM",
    );
    expect(formatWeekdayDayAndTime(sundayEveningInNewYork, "Europe/London", "en")).toBe(
      "Monday, November 30 at 12:30 AM",
    );
  });
});

describe("onePerLanguage", () => {
  it("makes each language's value once, and gives the same one every time", () => {
    const made: string[] = [];
    const formatIn = onePerLanguage((language) => {
      made.push(language);
      return { language };
    });

    const first = formatIn("en");

    expect(formatIn("en")).toBe(first);
    expect(made).toEqual(["en"]);
  });
});
