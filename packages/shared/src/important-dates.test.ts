import { describe, expect, it } from "vitest";
import { ImportantDateTitle, MAX_IMPORTANT_DATE_TITLE_LENGTH, NewImportantDate } from "./important-dates";

const momsBirthday = { kind: "birthday", title: "Mom", month: 3, day: 3 } as const;

describe("NewImportantDate", () => {
  it("trims the title", () => {
    expect(NewImportantDate.parse({ ...momsBirthday, title: "  Mom " })).toEqual(momsBirthday);
  });

  it("accepts a birthday or an anniversary with or without its year", () => {
    expect(NewImportantDate.safeParse(momsBirthday).success).toBe(true);
    expect(
      NewImportantDate.safeParse({ kind: "anniversary", title: "Wedding", month: 6, day: 12, year: 2019 })
        .success,
    ).toBe(true);
  });

  it("accepts 29 February when no year rules it out", () => {
    expect(NewImportantDate.safeParse({ ...momsBirthday, month: 2, day: 29 }).success).toBe(true);
    expect(NewImportantDate.safeParse({ ...momsBirthday, month: 2, day: 29, year: 2000 }).success).toBe(
      true,
    );
  });

  it("accepts the latest year Kin keeps", () => {
    expect(NewImportantDate.safeParse({ ...momsBirthday, year: 2200 }).success).toBe(true);
  });

  it.each([
    ["a custom date without its year", { kind: "custom", title: "Moved in", month: 1, day: 9 }],
    ["a day the month doesn't have", { ...momsBirthday, month: 4, day: 31 }],
    ["29 February in a common year", { ...momsBirthday, month: 2, day: 29, year: 2027 }],
    ["month 13", { ...momsBirthday, month: 13 }],
    ["day 0", { ...momsBirthday, day: 0 }],
    ["a blank title", { ...momsBirthday, title: "  " }],
    ["a title past the limit", { ...momsBirthday, title: "a".repeat(MAX_IMPORTANT_DATE_TITLE_LENGTH + 1) }],
    ["a year before 1900", { ...momsBirthday, year: 1899 }],
    ["a year after 2200", { ...momsBirthday, year: 2201 }],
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
