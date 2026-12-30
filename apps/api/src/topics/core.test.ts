import { MAX_HOUSEHOLD_TOPICS, MAX_OPEN_TOPICS, TopicId, type NewTopic, type TopicChanges } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, alexId, jordanId, samId } from "../testing/households";
import {
  addTopic,
  afterTopicEdited,
  afterTopicRemoved,
  afterTopicsReordered,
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

const alex: TopicViewer = { member: alexId, revealedUpTo: undefined };
const sam: TopicViewer = { member: samId, revealedUpTo: undefined };
const alexAfterConsent: TopicViewer = { ...alex, revealedUpTo: now };

const topicId = (n: number) => TopicId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`);

const topic = (n: number, fields: Partial<Topic> = {}): Topic => ({
  id: topicId(n),
  author: alexId,
  typist: alexId,
  text: `Topic ${n}`,
  privateSince: null,
  position: n,
  addedAt: earlier,
  ...fields,
});

const weekendAway = topic(1, { text: "Plan a weekend away" });
const daycare = topic(2, { text: "Daycare costs", author: samId });
const samsSurprise = topic(3, { text: "Alex's birthday surprise", author: samId, privateSince: earlier });
const alexsWorry = topic(4, { text: "Feeling stretched at work", privateSince: earlier });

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

  it("keeps hidden another Member's Private Topic added after Consent", () => {
    const addedDuring = topic(5, { text: "Next week's worry", author: samId, privateSince: later, addedAt: later });
    const addedAtConsent = topic(6, { text: "Raised at Consent", author: samId, privateSince: now, addedAt: now });

    expect(textsOf(toTopicInbox([addedDuring, addedAtConsent], alexAfterConsent).topics)).toEqual([
      "Raised at Consent",
    ]);
  });

  it("shows every Member the other Members' Private Topics once Consent is given", () => {
    expect(textsOf(toTopicInbox([weekendAway, samsSurprise, alexsWorry], alexAfterConsent).topics)).toEqual([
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
  const addByAlex = (topic: NewTopic) =>
    addTopic({ topics: [], household: alexAndSam, viewer: alex, id: topicId(9), now, topic });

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
          typist: alexId,
          text: "Kids' swim lessons",
          privateSince: now,
          position: 4,
          addedAt: now,
        },
        limits: { inboxHoldsAtMost: 100, householdHoldsAtMost: 1000 },
      },
    });
  });

  it("starts an empty inbox at the first position", () => {
    const added = addByAlex({ text: "Daycare costs", private: false });

    expect(added.ok && added.value.topic.position).toBe(0);
  });

  describe("into an inbox holding as many Topics as a Member may see", () => {
    const addOneMore = (topics: readonly Topic[], viewer: TopicViewer) =>
      addTopic({ topics, household: alexAndSam, viewer, id: topicId(9), now, topic: { text: "One more", private: false } });
    const samsTopics = (length: number, fields: Partial<Topic>) =>
      Array.from({ length }, (_, n) => topic(n + 10, { author: samId, ...fields }));
    const fullOf = (fields: Partial<Topic>) => samsTopics(MAX_OPEN_TOPICS, fields);
    const refused = { ok: false, error: "topic-inbox-full" };

    it("refuses a Topic when the viewer sees them all", () => {
      expect(addOneMore(fullOf({}), alex)).toEqual(refused);
      expect(addOneMore(fullOf({ privateSince: earlier }), sam)).toEqual(refused);
      expect(addOneMore(fullOf({ privateSince: earlier }), alexAfterConsent)).toEqual(refused);
    });

    it("takes one when any of them is hidden from the viewer, so the limit never tells how many are", () => {
      const [first, ...others] = fullOf({});
      if (!first) throw new Error("The inbox holds Topics");

      expect(addOneMore([{ ...first, privateSince: earlier }, ...others], alex).ok).toBe(true);
      expect(addOneMore(fullOf({ privateSince: earlier }), alex).ok).toBe(true);
    });

    it("refuses one once the Household holds all it can, even when the viewer sees none of them", () => {
      expect(addOneMore(samsTopics(MAX_HOUSEHOLD_TOPICS - 1, { privateSince: earlier }), alex).ok).toBe(true);
      expect(addOneMore(samsTopics(MAX_HOUSEHOLD_TOPICS, { privateSince: earlier }), alex)).toEqual(refused);
    });
  });

  it("keeps the Member adding a Topic as its typist when it comes from another Member", () => {
    const added = addByAlex({ text: "Daycare costs", private: false, author: samId });

    expect(added.ok && added.value.topic).toMatchObject({ author: samId, typist: alexId });
  });

  it("takes a Topic from a Member who hasn't signed in, as that Member's", () => {
    const added = addByAlex({ text: "Daycare costs", private: false, author: samId });

    expect(added.ok && added.value.topic.author).toBe(samId);
  });

  it("lets a Member name themselves as the author of a private Topic", () => {
    const added = addByAlex({ text: "Feeling stretched at work", private: true, author: alexId });

    expect(added.ok && added.value.topic).toMatchObject({ author: alexId, privateSince: now });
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
    }, later);

    expect(edited).toEqual({
      ok: true,
      value: {
        topic: { ...daycare, text: "Daycare costs for next year" },
        write: { id: daycare.id, text: "Daycare costs for next year" },
      },
    });
  });

  it("lets the author mark their Topic private, and back", () => {
    const marked = editTopic([weekendAway], alex, weekendAway.id, { private: true }, later);
    const unmarked = editTopic([alexsWorry], alex, alexsWorry.id, { private: false }, later);

    expect(marked.ok && marked.value.write).toEqual({ id: weekendAway.id, privateSince: later });
    expect(unmarked.ok && unmarked.value.write).toEqual({ id: alexsWorry.id, privateSince: null });
  });

  it("refuses to mark another Member's Topic private", () => {
    expect(editTopic([daycare], alex, daycare.id, { private: true }, later)).toEqual({
      ok: false,
      error: "not-topic-author",
    });
  });

  it("names no values to write for a change that matches the Topic as it is", () => {
    const edited = editTopic([daycare], alex, daycare.id, { text: "Daycare costs", private: false }, later);

    expect(edited).toEqual({ ok: true, value: { topic: daycare, write: { id: daycare.id } } });
  });

  it("treats another Member's Private Topic as not found, so its existence stays hidden", () => {
    expect(editTopic([samsSurprise], alex, samsSurprise.id, { text: "Seen it" }, later)).toEqual({
      ok: false,
      error: "topic-not-found",
    });
    expect(editTopic([weekendAway], alex, topicId(99), { text: "Gone" }, later)).toEqual({
      ok: false,
      error: "topic-not-found",
    });
  });
});

describe("editTopic once Consent is given", () => {
  const alexSees = (topic: Topic, revealedUpTo = now) =>
    textsOf(toTopicInbox([topic], { ...alex, revealedUpTo }).topics).length > 0;
  const editedBySam = (topic: Topic, changes: TopicChanges, at = later) => {
    const edited = editTopic([topic], { ...sam, revealedUpTo: now }, topic.id, changes, at);
    if (!edited.ok) throw new Error(edited.error);
    return edited.value.topic;
  };

  it("hides a shared Topic its author makes private, however long ago it was added, until the next Consent", () => {
    const hidden = editedBySam(daycare, { private: true });

    expect(alexSees(daycare)).toBe(true);
    expect(alexSees(hidden)).toBe(false);
    expect(alexSees(hidden, later)).toBe(true);
  });

  it("hides a revealed Private Topic again when its author shares it and makes it private once more", () => {
    const shared = editedBySam(samsSurprise, { private: false });

    expect(alexSees(samsSurprise)).toBe(true);
    expect(alexSees(editedBySam(shared, { private: true }))).toBe(false);
  });

  it("keeps a revealed Private Topic visible when its author rewords it or sends the switch as it was", () => {
    expect(alexSees(editedBySam(samsSurprise, { text: "Party on Saturday" }))).toBe(true);
    expect(alexSees(editedBySam(samsSurprise, { text: "Party on Saturday", private: true }))).toBe(true);
    expect(editTopic([samsSurprise], sam, samsSurprise.id, { private: true }, later)).toEqual({
      ok: true,
      value: { topic: samsSurprise, write: { id: samsSurprise.id } },
    });
  });

  it("reaches another Member's Private Topic, but still lets only its author unmark it", () => {
    expect(editTopic([samsSurprise], alexAfterConsent, samsSurprise.id, { text: "Party on Saturday" }, later)).toEqual({
      ok: true,
      value: {
        topic: { ...samsSurprise, text: "Party on Saturday" },
        write: { id: samsSurprise.id, text: "Party on Saturday" },
      },
    });
    expect(editTopic([samsSurprise], alexAfterConsent, samsSurprise.id, { private: false }, later)).toEqual({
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

describe("removeTopic once Consent is given", () => {
  it("removes another Member's Private Topic", () => {
    expect(removeTopic([samsSurprise], alexAfterConsent, samsSurprise.id)).toEqual({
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

  it("orders the other Members' Private Topics too once Consent is given", () => {
    const reordered = reorderTopics(inbox, alexAfterConsent, [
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

describe("afterTopicsReordered", () => {
  it("refuses an order whose write missed, a Topic in it gone or made private since, as out of date", () => {
    expect(afterTopicsReordered("missed", [weekendAway, daycare], alex)).toEqual({ ok: false, error: "order-out-of-date" });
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
