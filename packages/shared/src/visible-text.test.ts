import { describe, expect, it } from "vitest";
import { visibleText } from "./visible-text";

const text = visibleText(100);

describe("visible text", () => {
  it.each([
    ["the first half of an emoji", "A picnic \ud83d"],
    ["the second half of an emoji", "\ude0a A picnic"],
    ["an emoji's halves the wrong way round", "A \ude0a\ud83d picnic"],
  ])("refuses %s, which Postgres can't store in a Summary", (_, broken) => {
    expect(text.safeParse(broken).success).toBe(false);
  });

  it.each(["A picnic 😊", "👨‍👩‍👧 day", "Zoë's café, 日本, 𠮷野家", "👍🏽"])("takes whole characters: %s", (whole) => {
    expect(text.parse(whole)).toBe(whole);
  });
});
