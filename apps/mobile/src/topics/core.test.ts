import { MAX_TOPIC_LENGTH, MemberId, TopicId, type TopicView } from "@kin/shared";
import {
  afterTopicCallFailed,
  afterTopicsLoadFailed,
  canChangePrivacy,
  topicFrom,
  orderAfterMoving,
  withTopicEdited,
  withTopicRemoved,
} from "./core";

const alex = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const sam = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");

const topic = (n: number, text: string): TopicView => ({
  id: TopicId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  text,
  private: false,
  author: alex,
});

const weekend = topic(1, "Plan a weekend away");
const daycare = topic(2, "Daycare costs");
const swimming = topic(3, "Swim lessons");
const inbox = [weekend, daycare, swimming];

describe("topicFrom", () => {
  it("trims what was typed", () => {
    expect(topicFrom("  Plan a weekend away ", true)).toEqual({
      ok: true,
      value: { text: "Plan a weekend away", private: true },
    });
  });

  it.each([
    ["nothing typed", "   ", "topics.textRequired"],
    ["too much typed", "a".repeat(MAX_TOPIC_LENGTH + 1), "topics.textTooLong"],
  ] as const)("refuses %s", (_, text, problem) => {
    expect(topicFrom(text, false)).toEqual({ ok: false, error: problem });
  });
});

describe("canChangePrivacy", () => {
  it("lets only a Topic's author change whether it's private", () => {
    expect(canChangePrivacy(weekend, alex)).toBe(true);
    expect(canChangePrivacy(weekend, sam)).toBe(false);
  });
});

describe("orderAfterMoving", () => {
  it("moves a Topic up or down one place", () => {
    expect(orderAfterMoving(inbox, swimming.id, "up")).toEqual([weekend.id, swimming.id, daycare.id]);
    expect(orderAfterMoving(inbox, weekend.id, "down")).toEqual([daycare.id, weekend.id, swimming.id]);
  });

  it("can't move the first Topic up or the last one down", () => {
    expect(orderAfterMoving(inbox, weekend.id, "up")).toBeUndefined();
    expect(orderAfterMoving(inbox, swimming.id, "down")).toBeUndefined();
  });
});

describe("the inbox after a change", () => {
  it("replaces an edited Topic where it stands", () => {
    const edited = { ...daycare, text: "Daycare costs next year", private: true };

    expect(withTopicEdited(inbox, edited)).toEqual([weekend, edited, swimming]);
  });

  it("drops a removed Topic", () => {
    expect(withTopicRemoved(inbox, daycare.id)).toEqual([weekend, swimming]);
  });
});

describe("afterTopicsLoadFailed", () => {
  it.each([
    ["unreachable", { kind: "load-failed" }],
    ["signed-out", { kind: "check-session" }],
    ["household-not-set-up", { kind: "check-session" }],
  ] as const)("after %s", (error, decision) => {
    expect(afterTopicsLoadFailed(error)).toEqual(decision);
  });
});

describe("afterTopicCallFailed", () => {
  it.each([
    ["unreachable", { kind: "stay", problem: "common.unreachable" }],
    ["topic-inbox-full", { kind: "stay", problem: "topics.inboxFull" }],
    // Someone changed the inbox since this screen loaded it.
    ["topic-not-found", { kind: "reload" }],
    ["order-out-of-date", { kind: "reload" }],
    // The session or the Household is gone: the session decides where to go.
    ["signed-out", { kind: "check-session" }],
    ["household-not-set-up", { kind: "check-session" }],
  ] as const)("after %s", (error, decision) => {
    expect(afterTopicCallFailed(error)).toEqual(decision);
  });
});
