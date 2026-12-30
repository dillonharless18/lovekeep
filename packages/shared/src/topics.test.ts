import { describe, expect, it } from "vitest";
import { MAX_HOUSEHOLD_TOPICS, MAX_TOPIC_LENGTH, NewTopic, TopicChanges, TopicOrder } from "./topics";

const topicIds = [
  "1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9",
  "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d",
];

describe("NewTopic", () => {
  it("trims the text", () => {
    expect(NewTopic.parse({ text: "  Plan a weekend away ", private: false })).toEqual({
      text: "Plan a weekend away",
      private: false,
    });
  });

  it("carries the Member it comes from, when the request names one", () => {
    const fromSam = { text: "Daycare costs", private: false, author: "6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e" };

    expect(NewTopic.parse(fromSam)).toEqual(fromSam);
  });

  it.each([
    ["an author that isn't a Member id", { text: "Daycare costs", private: false, author: "Sam" }],
    ["a null author", { text: "Daycare costs", private: false, author: null }],
    ["an empty author", { text: "Daycare costs", private: false, author: "" }],
    ["blank text", { text: "   ", private: false }],
    ["text past the limit", { text: "a".repeat(MAX_TOPIC_LENGTH + 1), private: false }],
    ["no private flag", { text: "Daycare costs" }],
    ["a bidi override", { text: "Daycare \u202Estsoc", private: false }],
    ["an embedded line separator", { text: "Daycare\u2028costs", private: false }],
    ["only zero-width characters", { text: "\u200B\u200D", private: false }],
  ])("refuses %s", (_, input) => {
    expect(NewTopic.safeParse(input).success).toBe(false);
  });

  it("accepts emoji built with the zero-width joiner", () => {
    const familyTrip = "Family trip \u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    expect(NewTopic.safeParse({ text: familyTrip, private: false }).success).toBe(true);
  });

  it("accepts text right at the limit", () => {
    expect(NewTopic.safeParse({ text: "a".repeat(MAX_TOPIC_LENGTH), private: true }).success).toBe(
      true,
    );
  });
});

describe("TopicChanges", () => {
  it("accepts a change to the text or the private flag alone", () => {
    expect(TopicChanges.parse({ text: " Daycare " })).toEqual({ text: "Daycare" });
    expect(TopicChanges.parse({ private: true })).toEqual({ private: true });
  });

  it("holds new text to the same rule as a new Topic", () => {
    expect(TopicChanges.safeParse({ text: "Daycare \u202Estsoc" }).success).toBe(false);
  });

  it("refuses a change that changes nothing", () => {
    expect(TopicChanges.safeParse({}).success).toBe(false);
  });
});

describe("TopicOrder", () => {
  it("refuses an order naming a Topic twice", () => {
    expect(TopicOrder.safeParse({ order: [topicIds[0], topicIds[1], topicIds[0]] }).success).toBe(
      false,
    );
  });

  it("takes an order of as many Topics as a Household can hold, and refuses a longer one", () => {
    const orderOf = (length: number) =>
      Array.from({ length }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`);
    expect(TopicOrder.safeParse({ order: orderOf(MAX_HOUSEHOLD_TOPICS) }).success).toBe(true);
    expect(TopicOrder.safeParse({ order: orderOf(MAX_HOUSEHOLD_TOPICS + 1) }).success).toBe(false);
  });
});
