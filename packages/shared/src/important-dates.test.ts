import { describe, expect, it } from "vitest";
import {
  DEFAULT_LEAD_TIME_DAYS,
  ImportantDateTitle,
  LEAD_TIMES_IN_DAYS,
  ImportantDateToAdd,
  ImportantDateView,
  MAX_IMPORTANT_DATE_TITLE_LENGTH,
  NewImportantDate,
} from "./important-dates";

const momsBirthday = {
  kind: "birthday",
  title: "Mom",
  month: 3,
  day: 3,
  leadTimeDays: DEFAULT_LEAD_TIME_DAYS,
} as const;

describe("NewImportantDate", () => {
  it("trims the title", () => {
    expect(NewImportantDate.parse({ ...momsBirthday, title: "  Mom " })).toEqual(momsBirthday);
  });

  it("accepts a birthday or an anniversary with or without its year", () => {
    expect(NewImportantDate.safeParse(momsBirthday).success).toBe(true);
    expect(
      NewImportantDate.safeParse({
        kind: "anniversary",
        title: "Wedding",
        month: 6,
        day: 12,
        year: 2019,
        leadTimeDays: 7,
      }).success,
    ).toBe(true);
  });

  it("accepts 29 February when no year rules it out", () => {
    expect(NewImportantDate.safeParse({ ...momsBirthday, month: 2, day: 29 }).success).toBe(true);
    expect(NewImportantDate.safeParse({ ...momsBirthday, month: 2, day: 29, year: 2000 }).success).toBe(
      true,
    );
  });

  it.each(LEAD_TIMES_IN_DAYS)("accepts a lead time of %i days", (leadTimeDays) => {
    expect(NewImportantDate.safeParse({ ...momsBirthday, leadTimeDays }).success).toBe(true);
  });

  it.each([
    ["a birthday", { kind: "birthday", title: "Mom", month: 3, day: 3 }],
    ["a custom date", { kind: "custom", title: "Moved in", month: 1, day: 9, year: 2027 }],
  ] as const)("gives %s added without a lead time two weeks", (_, input) => {
    expect(ImportantDateToAdd.parse(input).leadTimeDays).toBe(DEFAULT_LEAD_TIME_DAYS);
  });

  it("needs the lead time of a replacement, and of a date it reads back", () => {
    const withoutLeadTime = { kind: "birthday", title: "Mom", month: 3, day: 3 };

    expect(NewImportantDate.safeParse(withoutLeadTime).success).toBe(false);
    expect(
      ImportantDateView.safeParse({ ...withoutLeadTime, id: "1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9" }).success,
    ).toBe(false);
  });

  it("accepts the latest year Lovekeep keeps", () => {
    expect(NewImportantDate.safeParse({ ...momsBirthday, year: 2200 }).success).toBe(true);
  });

  it.each([
    ["a custom date without its year", { kind: "custom", title: "Moved in", month: 1, day: 9, leadTimeDays: 14 }],
    ["a day the month doesn't have", { ...momsBirthday, month: 4, day: 31 }],
    ["29 February in a common year", { ...momsBirthday, month: 2, day: 29, year: 2027 }],
    ["month 13", { ...momsBirthday, month: 13 }],
    ["day 0", { ...momsBirthday, day: 0 }],
    ["a blank title", { ...momsBirthday, title: "  " }],
    ["a title past the limit", { ...momsBirthday, title: "a".repeat(MAX_IMPORTANT_DATE_TITLE_LENGTH + 1) }],
    ["a year before 1900", { ...momsBirthday, year: 1899 }],
    ["a year after 2200", { ...momsBirthday, year: 2201 }],
    ["a lead time Lovekeep doesn't offer", { ...momsBirthday, leadTimeDays: 10 }],
    ["an unknown kind", { ...momsBirthday, kind: "holiday" }],
  ])("refuses %s", (_, input) => {
    expect(NewImportantDate.safeParse(input).success).toBe(false);
  });
});

describe("ImportantDateTitle", () => {
  it.each([
    ["a right-to-left override", "Mom\u202E"],
    ["only zero-width characters", "\u200B\u200C\u200D"],
    ["an embedded line separator", "Mom\u2028Dad"],
    ["only Hangul fillers", "\u115F\u1160\u3164\uFFA0"],
    ["only a blank Braille pattern", "\u2800"],
  ])("refuses %s", (_, title) => {
    expect(ImportantDateTitle.safeParse(title).success).toBe(false);
  });

  it("keeps a family emoji built with zero-width joiners", () => {
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";

    expect(ImportantDateTitle.parse(family)).toBe(family);
  });
});
