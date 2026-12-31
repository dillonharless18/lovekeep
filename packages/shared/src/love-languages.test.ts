import { describe, expect, it } from "vitest";
import { LoveLanguages } from "./love-languages";

describe("LoveLanguages", () => {
  it.each([
    ["none", []],
    ["one", ["quality-time"]],
    ["two, the first one first", ["physical-touch", "acts-of-service"]],
    ["the same two the other way round", ["acts-of-service", "physical-touch"]],
    ["the other two", ["words-of-affirmation", "receiving-gifts"]],
  ])("accepts %s, keeping the order", (_, choice) => {
    expect(LoveLanguages.parse(choice)).toEqual(choice);
  });

  it.each([
    ["three", ["quality-time", "physical-touch", "acts-of-service"]],
    ["the same one twice", ["quality-time", "quality-time"]],
    ["one Lovekeep doesn't know", ["cooking"]],
    ["one on its own instead of a list", "quality-time"],
  ])("refuses %s", (_, choice) => {
    expect(LoveLanguages.safeParse(choice).success).toBe(false);
  });
});
