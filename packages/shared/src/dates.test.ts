import { describe, expect, it } from "vitest";
import { formatDateTime, formatLocalTime, formatWeekday } from "./dates";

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
