import { HouseholdId, MAX_TOPIC_LENGTH, MemberId, TimeZone, TopicId, type HouseholdView, type TopicView } from "@lovekeep/shared";
import {
  afterTopicCallFailed,
  afterTopicsLoadFailed,
  canChangePrivacy,
  editingTopic,
  losesPrivacy,
  newTopicForm,
  topicFrom,
  orderAfterMoving,
  topicAdded,
  topicAuthor,
  topicSaveFrom,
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

const household: HouseholdView = {
  id: HouseholdId.parse("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"),
  language: "en",
  timeZone: TimeZone.parse("Europe/London"),
  members: [
    { id: alex, name: "Alex", loveLanguages: [], linked: true, you: true },
    { id: sam, name: "Sam", loveLanguages: [], linked: false, you: false },
  ],
};

describe("newTopicForm", () => {
  it("starts empty, from the signed-in Member and not private", () => {
    expect(newTopicForm(alex)).toEqual({ text: "", author: alex, isPrivate: false });
  });
});

describe("losesPrivacy", () => {
  it.each([
    ["private, from your partner", sam, true, true],
    ["private, your own", alex, true, false],
    ["not private, from your partner", sam, false, false],
  ])("for a Topic %s", (_, author, isPrivate, loses) => {
    expect(losesPrivacy({ text: "Daycare costs", author, isPrivate }, alex)).toBe(loses);
  });
});

describe("topicFrom", () => {
  it("trims what was typed", () => {
    expect(topicFrom({ text: "  Plan a weekend away ", author: alex, isPrivate: true }, alex)).toEqual({
      ok: true,
      value: { text: "Plan a weekend away", private: true, author: alex },
    });
  });

  it("never makes the other Member's Topic private, even when private was chosen before them", () => {
    expect(topicFrom({ text: "Daycare costs", author: sam, isPrivate: true }, alex)).toEqual({
      ok: true,
      value: { text: "Daycare costs", private: false, author: sam },
    });
  });

  it.each([
    ["nothing typed", "   ", "topics.textRequired"],
    ["too much typed", "a".repeat(MAX_TOPIC_LENGTH + 1), "topics.textTooLong"],
    ["only zero-width characters", "\u200B\u200B", "topics.textInvalid"],
    ["a bidi override", "Daycare \u202Estsoc", "topics.textInvalid"],
  ] as const)("refuses %s", (_, text, problem) => {
    expect(topicFrom({ text, author: alex, isPrivate: false }, alex)).toEqual({ ok: false, error: problem });
  });
});

describe("topicSaveFrom", () => {
  const spoofed = topic(4, "Daycare \u202Estsoc");
  const open = editingTopic(weekend);
  const openPrivate = editingTopic({ ...weekend, private: true });
  const partnersPrivate = editingTopic({ ...weekend, author: sam, private: true });

  it.each([
    ["the words", { ...open, text: "Weekend in Asheville" }, { text: "Weekend in Asheville" }],
    ["Private, turned on", { ...open, isPrivate: true }, { private: true }],
    ["Private, turned off", { ...openPrivate, isPrivate: false }, { private: false }],
    ["both", { ...open, text: "Asheville", isPrivate: true }, { text: "Asheville", private: true }],
    ["the partner's words", { ...partnersPrivate, text: "Asheville" }, { text: "Asheville" }],
  ])("sends only what was changed: %s", (_, editing, changes) => {
    expect(topicSaveFrom(editing, alex)).toEqual({ kind: "send", changes });
  });

  it.each([
    ["nothing was touched", open],
    ["nothing was touched on the partner's private Topic", partnersPrivate],
    ["only spaces were added around the words", { ...open, text: " Plan a weekend away " }],
    ["the words are ones the rule would refuse", editingTopic(spoofed)],
  ])("sends nothing when %s", (_, editing) => {
    expect(topicSaveFrom(editing, alex)).toEqual({ kind: "nothing-to-send" });
  });

  it.each([
    ["nothing was touched", openPrivate, { private: true }],
    ["only the words were changed", { ...openPrivate, text: "Asheville" }, { text: "Asheville", private: true }],
  ])("always sends that your own Topic is private: %s", (_, editing, changes) => {
    expect(topicSaveFrom(editing, alex)).toEqual({ kind: "send", changes });
  });

  it.each([
    ["Private", { ...open, alreadySent: { private: true } }, { private: false }],
    ["the words", { ...open, alreadySent: { text: "Asheville" } }, { text: "Plan a weekend away" }],
  ])("sends %s again when put back after an earlier Save sent it", (_, editing, changes) => {
    expect(topicSaveFrom(editing, alex)).toEqual({ kind: "send", changes });
  });

  it("lets a Topic whose text the rule would refuse change only its privacy", () => {
    expect(topicSaveFrom({ ...editingTopic(spoofed), isPrivate: true }, alex)).toEqual({
      kind: "send",
      changes: { private: true },
    });
  });

  it.each([
    ["Daycare \u202Estsoc", "topics.textInvalid"],
    ["  ", "topics.textRequired"],
  ])("holds changed text to the rule for new Topics: %j", (text, problem) => {
    expect(topicSaveFrom({ ...open, text }, alex)).toEqual({ kind: "refused", problem });
  });
});

describe("topicAdded", () => {
  it("gives the text of the Topic just added", () => {
    expect(topicAdded(inbox, daycare.id, household)).toEqual({ kind: "named", text: "Daycare costs" });
  });

  it("names the other Member when the Topic comes from them", () => {
    expect(topicAdded([{ ...daycare, author: sam }], daycare.id, household)).toEqual({
      kind: "from-partner",
      text: "Daycare costs",
      name: "Sam",
    });
  });

  it("keeps a private Topic's text out", () => {
    expect(topicAdded([{ ...daycare, private: true }], daycare.id, household)).toEqual({ kind: "private" });
  });

  it.each([
    ["none was just added", inbox, undefined],
    ["the Topics haven't loaded", undefined, daycare.id],
    ["it has since been removed", [weekend, swimming], daycare.id],
  ])("says nothing when %s", (_, topics, justAdded) => {
    expect(topicAdded(topics, justAdded, household)).toBeUndefined();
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
    ["topic-not-found", { kind: "reload" }],
    ["order-out-of-date", { kind: "reload" }],
    ["not-topic-author", { kind: "reload" }],
    ["member-not-in-household", { kind: "check-session" }],
    ["signed-out", { kind: "check-session" }],
    ["household-not-set-up", { kind: "check-session" }],
  ] as const)("after %s", (error, decision) => {
    expect(afterTopicCallFailed(error)).toEqual(decision);
  });
});

describe("topicAuthor", () => {
  it("finds the Member who added the Topic", () => {
    expect(topicAuthor(household, { ...weekend, author: sam })?.name).toBe("Sam");
    expect(topicAuthor(household, weekend)?.name).toBe("Alex");
  });

  it("gives no author for a Member outside the Household", () => {
    const stranger = MemberId.parse("7c3f4e5d-6071-4c8d-8e9f-1a2b3c4d5e6f");

    expect(topicAuthor(household, { ...weekend, author: stranger })).toBeUndefined();
  });
});
