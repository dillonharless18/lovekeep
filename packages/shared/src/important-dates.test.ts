import { describe, expect, it } from "vitest";
import { MAX_IMPORTANT_DATE_TITLE_LENGTH, NewImportantDate } from "./important-dates";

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

  it.each([
    ["a custom date without its year", { kind: "custom", title: "Moved in", month: 1, day: 9 }],
    ["a day the month doesn't have", { ...momsBirthday, month: 4, day: 31 }],
    ["29 February in a common year", { ...momsBirthday, month: 2, day: 29, year: 2027 }],
    ["month 13", { ...momsBirthday, month: 13 }],
    ["day 0", { ...momsBirthday, day: 0 }],
    ["a blank title", { ...momsBirthday, title: "  " }],
    ["a title past the limit", { ...momsBirthday, title: "a".repeat(MAX_IMPORTANT_DATE_TITLE_LENGTH + 1) }],
    ["a year before 1900", { ...momsBirthday, year: 1899 }],
    ["an unknown kind", { ...momsBirthday, kind: "holiday" }],
  ])("refuses %s", (_, input) => {
    expect(NewImportantDate.safeParse(input).success).toBe(false);
  });
});
