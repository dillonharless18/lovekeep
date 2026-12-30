import { isMemberOf, type Household } from "../households/core";
import type { ConsentedMeeting } from "../meetings/core";
import {
  err,
  MAX_HOUSEHOLD_TOPICS,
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
} from "@lovekeep/shared";

export type Topic = {
  readonly id: TopicId;
  readonly author: MemberId;
  readonly typist: MemberId | null;
  readonly text: string;
  readonly privateSince: Date | null;
  readonly position: number;
  readonly addedAt: Date;
};

export type TopicWrite = {
  readonly id: TopicId;
  readonly text?: string;
  readonly privateSince?: Date | null;
};

export type TopicPosition = {
  readonly id: TopicId;
  readonly position: number;
};

export type TopicReorderWrite = {
  readonly order: readonly TopicId[];
  readonly positions: readonly TopicPosition[];
};

export type TopicWriteOutcome = "matched" | "missed";

export type TopicViewer = {
  readonly member: MemberId;
  readonly revealedUpTo: Date | undefined;
};

const latestConsentGivenAt = (latestConsentedMeeting: ConsentedMeeting | undefined) => latestConsentedMeeting?.consent.givenAt;

export const topicViewer = (member: MemberId, latestConsentedMeeting: ConsentedMeeting | undefined): TopicViewer => ({
  member,
  revealedUpTo: latestConsentGivenAt(latestConsentedMeeting),
});

const isRevealed = (topic: Topic, revealedUpTo: Date | undefined) =>
  topic.privateSince === null || (revealedUpTo !== undefined && topic.privateSince <= revealedUpTo);

export const isVisibleTo = (topic: Topic, viewer: TopicViewer) =>
  topic.author === viewer.member || isRevealed(topic, viewer.revealedUpTo);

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

export const seesEach = (topics: readonly Topic[], viewer: TopicViewer, ids: readonly TopicId[]) =>
  ids.every((id) => findVisible(topics, viewer, id) !== undefined);

export const toTopicView = (topic: Topic): TopicView => ({
  id: topic.id,
  text: topic.text,
  private: topic.privateSince !== null,
  author: topic.author,
});

export const toTopicInbox = (topics: readonly Topic[], viewer: TopicViewer): TopicInbox => ({
  topics: visibleInOrder(topics, viewer).map(toTopicView),
});

export const topicsRevealedToAll = (
  topics: readonly Topic[],
  latestConsentedMeeting: ConsentedMeeting | undefined,
): readonly TopicView[] =>
  inOrder(topics)
    .filter((topic) => isRevealed(topic, latestConsentGivenAt(latestConsentedMeeting)))
    .map(toTopicView);

export type TopicLimits = {
  readonly inboxHoldsAtMost: number;
  readonly householdHoldsAtMost: number;
};

export const TOPIC_LIMITS: TopicLimits = {
  inboxHoldsAtMost: MAX_OPEN_TOPICS,
  householdHoldsAtMost: MAX_HOUSEHOLD_TOPICS,
};

export type TopicAddition = {
  readonly topic: Topic;
  readonly limits: TopicLimits;
};

// The Household's total counts Topics hidden from the viewer, so it must stay far above the inbox limit: a refusal below that limit tells them how many are hidden.
export const inboxIsFullFor = (topics: readonly Topic[], viewer: TopicViewer, limits: TopicLimits) =>
  topics.length >= limits.householdHoldsAtMost ||
  topics.filter((topic) => isVisibleTo(topic, viewer)).length >= limits.inboxHoldsAtMost;

export const addTopic = (input: {
  readonly topics: readonly Topic[];
  readonly household: Household;
  readonly viewer: TopicViewer;
  readonly id: TopicId;
  readonly now: Date;
  readonly topic: NewTopic;
}): Result<TopicAddition, Exclude<TopicErrors["add"], "household-not-set-up">> => {
  const { topics, household, viewer, id, now, topic } = input;
  const author = topic.author ?? viewer.member;
  if (!isMemberOf(household, author)) return err("member-not-in-household");
  if (topic.private && author !== viewer.member) return err("not-topic-author");
  if (inboxIsFullFor(topics, viewer, TOPIC_LIMITS)) return err("topic-inbox-full");

  const last = Math.max(-1, ...topics.map(({ position }) => position));
  return ok({
    topic: {
      id,
      author,
      typist: viewer.member,
      text: topic.text,
      privateSince: topic.private ? now : null,
      position: last + 1,
      addedAt: now,
    },
    limits: TOPIC_LIMITS,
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

const privateSinceAfter = (topic: Topic, written: TopicWrite["privateSince"]) => {
  if (written === undefined) return topic.privateSince;
  return written === null ? null : (topic.privateSince ?? written);
};

export const withWrite = (topic: Topic, { text = topic.text, privateSince }: TopicWrite): Topic => ({
  ...topic,
  text,
  privateSince: privateSinceAfter(topic, privateSince),
});

export const editTopic = (
  topics: readonly Topic[],
  viewer: TopicViewer,
  id: TopicId,
  changes: TopicChanges,
  now: Date,
): Result<TopicEdit, Exclude<TopicErrors["edit"], "household-not-set-up">> => {
  const topic = findVisible(topics, viewer, id);
  if (!topic) return err("topic-not-found");
  const isPrivate = topic.privateSince !== null;
  const switchesPrivacy = (changes.private ?? isPrivate) !== isPrivate;
  if (switchesPrivacy && topic.author !== viewer.member) return err("not-topic-author");

  const write: TopicWrite = {
    id,
    ...(changes.text !== undefined && changes.text !== topic.text ? { text: changes.text } : {}),
    ...(switchesPrivacy ? { privateSince: changes.private ? now : null } : {}),
  };
  return ok({ topic: withWrite(topic, write), write });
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

export const afterTopicsReordered = (
  outcome: TopicWriteOutcome,
  inbox: readonly Topic[],
  viewer: TopicViewer,
): Result<TopicInbox, "order-out-of-date"> =>
  outcome === "matched" ? ok(toTopicInbox(inbox, viewer)) : err("order-out-of-date");

export const topicsExport = (topics: readonly Topic[], member: MemberId | undefined): ExportedTopic[] =>
  (member ? visibleInOrder(topics, topicViewer(member, undefined)) : []).map((topic) => ({
    ...toTopicView(topic),
    addedAt: topic.addedAt.toISOString(),
  }));
