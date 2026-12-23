import { MAX_OPEN_TOPICS, TopicId, type NewTopic } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, alexId, jordanId, samId } from "../testing/households";
import {
  addTopic,
  afterTopicEdited,
  afterTopicRemoved,
  afterTopicStored,
  editTopic,
  removeTopic,
  reorderTopics,
  toTopicInbox,
  topicsExport,
  type Topic,
  type TopicViewer,
} from "./core";

const now = new Date("2026-11-20T09:30:00.000Z");
const earlier = new Date("2026-11-18T19:00:00.000Z");
const later = new Date("2026-11-20T10:15:00.000Z");

const alex: TopicViewer = { member: alexId, meetingStartedAt: undefined };
const sam: TopicViewer = { member: samId, meetingStartedAt: undefined };
const alexInMeeting: TopicViewer = { ...alex, meetingStartedAt: now };

const topicId = (n: number) => TopicId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`);

const topic = (n: number, fields: Partial<Topic> = {}): Topic => ({
  id: topicId(n),
  author: alexId,
  text: `Topic ${n}`,
  private: false,
  position: n,
  addedAt: earlier,
  ...fields,
});

const weekendAway = topic(1, { text: "Plan a weekend away" });
const daycare = topic(2, { text: "Daycare costs", author: samId });
const samsSurprise = topic(3, { text: "Alex's birthday surprise", author: samId, private: true });
const alexsWorry = topic(4, { text: "Feeling stretched at work", private: true });

const textsOf = (topics: readonly { readonly text: string }[]) => topics.map(({ text }) => text);

describe("toTopicInbox", () => {
  it("shows the Topics in the Household's order, leaving out other Members' Private Topics", () => {
    const inbox = toTopicInbox([alexsWorry, daycare, samsSurprise, weekendAway], alex);

    expect(inbox).toEqual({
      topics: [
        { id: weekendAway.id, text: "Plan a weekend away", private: false, author: alexId },
        { id: daycare.id, text: "Daycare costs", private: false, author: samId },
        { id: alexsWorry.id, text: "Feeling stretched at work", private: true, author: alexId },
      ],
    });
  });

  it("shows each Member their own Private Topics", () => {
    expect(textsOf(toTopicInbox([weekendAway, samsSurprise, alexsWorry], sam).topics)).toEqual([
      "Plan a weekend away",
      "Alex's birthday surprise",
    ]);
  });

  it("keeps hidden another Member's Private Topic added after the Meeting started", () => {
    const addedDuring = topic(5, { text: "Next week's worry", author: samId, private: true, addedAt: later });
    const addedAtTheStart = topic(6, { text: "Raised at the start", author: samId, private: true, addedAt: now });

    expect(textsOf(toTopicInbox([addedDuring, addedAtTheStart], alexInMeeting).topics)).toEqual([
      "Raised at the start",
    ]);
  });

  it("shows every Member the other Members' Private Topics once a Meeting is in progress", () => {
    expect(textsOf(toTopicInbox([weekendAway, samsSurprise, alexsWorry], alexInMeeting).topics)).toEqual([
      "Plan a weekend away",
      "Alex's birthday surprise",
      "Feeling stretched at work",
    ]);
  });

  it("keeps Topics that share a position in the order they were added", () => {
    const first = topic(7, { position: 2, addedAt: earlier, text: "First" });
    const second = topic(6, { position: 2, addedAt: now, text: "Second" });

    expect(textsOf(toTopicInbox([second, first], alex).topics)).toEqual(["First", "Second"]);
  });
});

describe("addTopic", () => {
  it("adds the Topic at the end of the inbox, by its author, at the current time, while there's room", () => {
    const added = addTopic({
      topics: [weekendAway, samsSurprise],
      household: alexAndSam,
      viewer: alex,
      id: topicId(9),
      now,
      topic: { text: "Kids' swim lessons", private: true },
    });

    expect(added).toEqual({
      ok: true,
      value: {
        topic: {
          id: topicId(9),
          author: alexId,
          text: "Kids' swim lessons",
          private: true,
          position: 4,
          addedAt: now,
        },
        inboxHoldsAtMost: MAX_OPEN_TOPICS,
      },
    });
  });

  it("starts an empty inbox at the first position", () => {
    const added = addTopic({
      topics: [],
      household: alexAndSam,
      viewer: alex,
      id: topicId(9),
      now,
      topic: { text: "Daycare costs", private: false },
    });

    expect(added.ok && added.value.topic.position).toBe(0);
  });

  it("refuses a Topic once the inbox is full, counting other Members' Private Topics", () => {
    const full = Array.from({ length: MAX_OPEN_TOPICS }, (_, n) =>
      topic(n + 10, { author: samId, private: true }),
    );

    expect(
      addTopic({
        topics: full,
        household: alexAndSam,
        viewer: alex,
        id: topicId(9),
        now,
        topic: { text: "One more", private: false },
      }),
    ).toEqual({ ok: false, error: "topic-inbox-full" });
  });

  const addByAlex = (topic: NewTopic) =>
    addTopic({ topics: [], household: alexAndSam, viewer: alex, id: topicId(9), now, topic });

  it("takes a Topic from another Member of the Household, linked or not, as that Member's", () => {
    const added = addByAlex({ text: "Daycare costs", private: false, author: samId });

    expect(added.ok && added.value.topic.author).toBe(samId);
  });

  it("lets a Member name themselves as the author of a private Topic", () => {
    const added = addByAlex({ text: "Feeling stretched at work", private: true, author: alexId });

    expect(added.ok && added.value.topic).toMatchObject({ author: alexId, private: true });
  });

  it("refuses a private Topic from another Member", () => {
    expect(addByAlex({ text: "Daycare costs", private: true, author: samId })).toEqual({
      ok: false,
      error: "not-topic-author",
    });
  });

  it.each([false, true])("refuses a Topic from someone outside the Household (private: %s)", (isPrivate) => {
    expect(addByAlex({ text: "Daycare costs", private: isPrivate, author: jordanId })).toEqual({
      ok: false,
      error: "member-not-in-household",
    });
  });
});

describe("afterTopicStored", () => {
  it("shows the stored Topic", () => {
    expect(afterTopicStored({ ok: true, value: undefined }, alexsWorry)).toEqual({
      ok: true,
      value: { id: alexsWorry.id, text: "Feeling stretched at work", private: true, author: alexId },
    });
  });

  it("refuses a Topic another add beat to the last place", () => {
    expect(afterTopicStored({ ok: false, error: "topic-inbox-full" }, alexsWorry)).toEqual({
      ok: false,
      error: "topic-inbox-full",
    });
  });
});

describe("editTopic", () => {
  it("changes the text of any Topic the viewer sees, writing only what changed", () => {
    const edited = editTopic([weekendAway, daycare], alex, daycare.id, {
      text: "Daycare costs for next year",
      private: false,
    });

    expect(edited).toEqual({
      ok: true,
      value: {
        topic: { ...daycare, text: "Daycare costs for next year" },
        write: { id: daycare.id, text: "Daycare costs for next year" },
      },
    });
  });

  it("lets the author mark their Topic private, and back", () => {
    const marked = editTopic([weekendAway], alex, weekendAway.id, { private: true });
    const unmarked = editTopic([alexsWorry], alex, alexsWorry.id, { private: false });

    expect(marked.ok && marked.value.write).toEqual({ id: weekendAway.id, private: true });
    expect(unmarked.ok && unmarked.value.topic.private).toBe(false);
  });

  it("refuses to mark another Member's Topic private", () => {
    expect(editTopic([daycare], alex, daycare.id, { private: true })).toEqual({
      ok: false,
      error: "not-topic-author",
    });
  });

  it("names no values to write for a change that matches the Topic as it is", () => {
    const edited = editTopic([daycare], alex, daycare.id, { text: "Daycare costs", private: false });

    expect(edited).toEqual({ ok: true, value: { topic: daycare, write: { id: daycare.id } } });
  });

  it("treats another Member's Private Topic as not found, so its existence stays hidden", () => {
    expect(editTopic([samsSurprise], alex, samsSurprise.id, { text: "Seen it" })).toEqual({
      ok: false,
      error: "topic-not-found",
    });
    expect(editTopic([weekendAway], alex, topicId(99), { text: "Gone" })).toEqual({
      ok: false,
      error: "topic-not-found",
    });
  });
});

describe("editTopic during a Meeting", () => {
  it("reaches another Member's Private Topic, but still lets only its author unmark it", () => {
    expect(editTopic([samsSurprise], alexInMeeting, samsSurprise.id, { text: "Party on Saturday" })).toEqual({
      ok: true,
      value: {
        topic: { ...samsSurprise, text: "Party on Saturday" },
        write: { id: samsSurprise.id, text: "Party on Saturday" },
      },
    });
    expect(editTopic([samsSurprise], alexInMeeting, samsSurprise.id, { private: false })).toEqual({
      ok: false,
      error: "not-topic-author",
    });
  });
});

describe("afterTopicEdited", () => {
  it("shows the edited Topic once its write matched", () => {
    expect(afterTopicEdited("matched", daycare)).toEqual({
      ok: true,
      value: { id: daycare.id, text: "Daycare costs", private: false, author: samId },
    });
  });

  it("treats a write that missed, the Topic gone or made private since, as not found", () => {
    expect(afterTopicEdited("missed", daycare)).toEqual({ ok: false, error: "topic-not-found" });
  });
});

describe("afterTopicRemoved", () => {
  it.each([
    ["matched", { ok: true, value: undefined }],
    ["missed", { ok: false, error: "topic-not-found" }],
  ] as const)("after a removal that %s", (outcome, result) => {
    expect(afterTopicRemoved(outcome)).toEqual(result);
  });
});

describe("removeTopic", () => {
  it("removes a Topic the viewer sees", () => {
    expect(removeTopic([weekendAway, daycare], alex, daycare.id)).toEqual({
      ok: true,
      value: daycare.id,
    });
  });

  it("can't remove another Member's Private Topic, or one that's gone", () => {
    expect(removeTopic([samsSurprise], alex, samsSurprise.id)).toEqual({
      ok: false,
      error: "topic-not-found",
    });
    expect(removeTopic([], alex, weekendAway.id)).toEqual({ ok: false, error: "topic-not-found" });
  });
});

describe("removeTopic during a Meeting", () => {
  it("removes another Member's Private Topic", () => {
    expect(removeTopic([samsSurprise], alexInMeeting, samsSurprise.id)).toEqual({
      ok: true,
      value: samsSurprise.id,
    });
  });
});

describe("reorderTopics", () => {
  const inbox = [weekendAway, daycare, samsSurprise, alexsWorry];

  it("puts the viewer's Topics in the order given, keeping hidden Topics where they were", () => {
    const reordered = reorderTopics(inbox, alex, [alexsWorry.id, weekendAway.id, daycare.id]);

    expect(reordered.ok && textsOf(reordered.value.inbox)).toEqual([
      "Feeling stretched at work",
      "Plan a weekend away",
      "Daycare costs",
    ]);
    expect(reordered.ok && reordered.value.writes).toEqual([
      { id: alexsWorry.id, position: 0 },
      { id: samsSurprise.id, position: 2 },
      { id: daycare.id, position: 3 },
    ]);
  });

  it("writes only the positions that change", () => {
    const reordered = reorderTopics(
      [topic(0), topic(1), topic(2)],
      alex,
      [topicId(0), topicId(2), topicId(1)],
    );

    expect(reordered.ok && reordered.value.writes).toEqual([
      { id: topicId(2), position: 1 },
      { id: topicId(1), position: 2 },
    ]);
  });

  it("orders the other Members' Private Topics too once a Meeting is in progress", () => {
    const reordered = reorderTopics(inbox, alexInMeeting, [
      samsSurprise.id,
      alexsWorry.id,
      weekendAway.id,
      daycare.id,
    ]);

    expect(reordered.ok && textsOf(reordered.value.inbox)).toEqual([
      "Alex's birthday surprise",
      "Feeling stretched at work",
      "Plan a weekend away",
      "Daycare costs",
    ]);
  });

  it.each([
    ["leaves out a Topic the viewer sees", [weekendAway.id, daycare.id]],
    ["names a Topic that's gone", [weekendAway.id, daycare.id, alexsWorry.id, topicId(99)]],
    ["names another Member's Private Topic", [weekendAway.id, daycare.id, alexsWorry.id, samsSurprise.id]],
  ])("refuses an order that %s as out of date", (_, order) => {
    expect(reorderTopics(inbox, alex, order)).toEqual({ ok: false, error: "order-out-of-date" });
  });
});

describe("topicsExport", () => {
  it("exports the Topics the Member sees outside a Meeting, in order, with who added each and when", () => {
    expect(topicsExport([samsSurprise, daycare, weekendAway], alexId)).toEqual([
      {
        id: weekendAway.id,
        text: "Plan a weekend away",
        private: false,
        author: alexId,
        addedAt: "2026-11-18T19:00:00.000Z",
      },
      {
        id: daycare.id,
        text: "Daycare costs",
        private: false,
        author: samId,
        addedAt: "2026-11-18T19:00:00.000Z",
      },
    ]);
  });

  it("exports nothing to someone who isn't a Member of the Household", () => {
    expect(topicsExport([daycare, weekendAway], undefined)).toEqual([]);
  });
});
