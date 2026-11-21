import { isLinkedTo, type Household } from "../households/core";
import type { Meeting } from "../meetings/core";
import type { Identity } from "../sessions/core";
import {
  err,
  MAX_OPEN_TOPICS,
  ok,
  type ExportedTopic,
  type MemberId,
  type NewTopic,
  type Result,
  type TopicChanges,
  type TopicErrors,
  type TopicId,
  type TopicInbox,
  type TopicView,
} from "@kin/shared";

export type Topic = {
  readonly id: TopicId;
  readonly author: MemberId;
  readonly text: string;
  readonly private: boolean;
  readonly position: number;
  readonly addedAt: Date;
};

export type TopicWrite = {
  readonly id: TopicId;
  readonly text?: string;
  readonly private?: boolean;
};

export type TopicPosition = {
  readonly id: TopicId;
  readonly position: number;
};

export type TopicWriteOutcome = "matched" | "missed";

export const memberIdOf = (household: Household, identity: Identity): MemberId | undefined =>
  household.members.find((member) => isLinkedTo(member, identity))?.id;

export const linkedMemberOf = (household: Household, identity: Identity): MemberId => {
  const member = memberIdOf(household, identity);
  if (!member) throw new Error("A Household found by identity has that identity's Member");
  return member;
};

export type TopicViewer = {
  readonly member: MemberId;
  readonly meetingStartedAt: Date | undefined;
};

export const topicViewer = (member: MemberId, inProgress: Meeting | undefined): TopicViewer => ({
  member,
  meetingStartedAt: inProgress?.startedAt,
});

export const isVisibleTo = (topic: Topic, viewer: TopicViewer) =>
  !topic.private ||
  topic.author === viewer.member ||
  (viewer.meetingStartedAt !== undefined && topic.addedAt <= viewer.meetingStartedAt);

const inOrder = (topics: readonly Topic[]): readonly Topic[] =>
  [...topics].sort(
    (a, b) =>
      a.position - b.position ||
      a.addedAt.getTime() - b.addedAt.getTime() ||
      a.id.localeCompare(b.id),
  );

const visibleInOrder = (topics: readonly Topic[], viewer: TopicViewer): readonly Topic[] =>
  inOrder(topics).filter((topic) => isVisibleTo(topic, viewer));

const findVisible = (topics: readonly Topic[], viewer: TopicViewer, id: TopicId) =>
  topics.find((topic) => topic.id === id && isVisibleTo(topic, viewer));

export const toTopicView = (topic: Topic): TopicView => ({
  id: topic.id,
  text: topic.text,
  private: topic.private,
  author: topic.author,
});

export const toTopicInbox = (topics: readonly Topic[], viewer: TopicViewer): TopicInbox => ({
  topics: visibleInOrder(topics, viewer).map(toTopicView),
});

export type TopicAddition = {
  readonly topic: Topic;
  readonly inboxHoldsAtMost: number;
};

// Counting hidden Topics lets a second linked Member near the cap infer how many are hidden from them.
export const addTopic = (input: {
  readonly topics: readonly Topic[];
  readonly author: MemberId;
  readonly id: TopicId;
  readonly now: Date;
  readonly topic: NewTopic;
}): Result<TopicAddition, "topic-inbox-full"> => {
  const { topics, author, id, now, topic } = input;
  if (topics.length >= MAX_OPEN_TOPICS) return err("topic-inbox-full");

  const last = Math.max(-1, ...topics.map(({ position }) => position));
  return ok({
    topic: { id, author, text: topic.text, private: topic.private, position: last + 1, addedAt: now },
    inboxHoldsAtMost: MAX_OPEN_TOPICS,
  });
};

export const afterTopicStored = (
  stored: Result<void, "topic-inbox-full">,
  topic: Topic,
): Result<TopicView, "topic-inbox-full"> => (stored.ok ? ok(toTopicView(topic)) : stored);

export type TopicEdit = {
  readonly topic: Topic;
  readonly write: TopicWrite;
};

export const editTopic = (
  topics: readonly Topic[],
  viewer: TopicViewer,
  id: TopicId,
  changes: TopicChanges,
): Result<TopicEdit, Exclude<TopicErrors["edit"], "household-not-set-up">> => {
  const topic = findVisible(topics, viewer, id);
  if (!topic) return err("topic-not-found");
  const newPrivate = changes.private === topic.private ? undefined : changes.private;
  if (newPrivate !== undefined && topic.author !== viewer.member) return err("not-topic-author");

  const changed = {
    ...(changes.text !== undefined && changes.text !== topic.text ? { text: changes.text } : {}),
    ...(newPrivate === undefined ? {} : { private: newPrivate }),
  };
  return ok({ topic: { ...topic, ...changed }, write: { id, ...changed } });
};

export const afterTopicEdited = (
  outcome: TopicWriteOutcome,
  topic: Topic,
): Result<TopicView, "topic-not-found"> =>
  outcome === "matched" ? ok(toTopicView(topic)) : err("topic-not-found");

export const removeTopic = (
  topics: readonly Topic[],
  viewer: TopicViewer,
  id: TopicId,
): Result<TopicId, "topic-not-found"> =>
  findVisible(topics, viewer, id) ? ok(id) : err("topic-not-found");

export const afterTopicRemoved = (outcome: TopicWriteOutcome): Result<void, "topic-not-found"> =>
  outcome === "matched" ? ok(undefined) : err("topic-not-found");

export type TopicReorder = {
  readonly inbox: readonly Topic[];
  readonly writes: readonly TopicPosition[];
};

export const reorderTopics = (
  topics: readonly Topic[],
  viewer: TopicViewer,
  order: readonly TopicId[],
): Result<TopicReorder, "order-out-of-date"> => {
  const visible = visibleInOrder(topics, viewer);
  const byId = new Map(visible.map((topic) => [topic.id, topic]));
  const reordered = order.flatMap((id) => byId.get(id) ?? []);
  if (reordered.length !== visible.length || order.length !== visible.length) {
    return err("order-out-of-date");
  }

  let next = 0;
  const all = inOrder(topics).map((topic) =>
    isVisibleTo(topic, viewer) ? (reordered[next++] ?? topic) : topic,
  );
  const writes = all.flatMap((topic, position) =>
    topic.position === position ? [] : [{ id: topic.id, position }],
  );
  const inbox = all
    .map((topic, position) => ({ ...topic, position }))
    .filter((topic) => isVisibleTo(topic, viewer));
  return ok({ inbox, writes });
};

export const topicsExport = (topics: readonly Topic[], member: MemberId | undefined): ExportedTopic[] =>
  (member ? visibleInOrder(topics, topicViewer(member, undefined)) : []).map((topic) => ({
    ...toTopicView(topic),
    addedAt: topic.addedAt.toISOString(),
  }));
