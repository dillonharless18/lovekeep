import { isLinkedTo, type Household } from "../households/core";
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

// A Topic in a Household's Topic Inbox. `position` orders the inbox; Topics
// added at the same moment may share one, and then the earlier-added comes
// first.
export type Topic = {
  readonly id: TopicId;
  readonly author: MemberId;
  readonly text: string;
  readonly private: boolean;
  readonly position: number;
  readonly addedAt: Date;
};

// The values of one Topic an edit changes, and no others.
export type TopicWrite = {
  readonly id: TopicId;
  readonly text?: string;
  readonly private?: boolean;
};

export type TopicPosition = {
  readonly id: TopicId;
  readonly position: number;
};

// The Member a signed-in identity is in the Household, if any.
export const memberIdOf = (household: Household, identity: Identity): MemberId | undefined =>
  household.members.find((member) => isLinkedTo(member, identity))?.id;

// Who is looking: a Member of the Household, or, for someone who isn't one,
// undefined, who sees no Private Topic at all.
type Viewer = MemberId | undefined;

// A Private Topic is seen only by its author. Ticket 08 shows it to every
// Member once the Meeting starts.
const isVisibleTo = (topic: Topic, viewer: Viewer) =>
  !topic.private || (viewer !== undefined && topic.author === viewer);

const inOrder = (topics: readonly Topic[]): readonly Topic[] =>
  [...topics].sort(
    (a, b) =>
      a.position - b.position ||
      a.addedAt.getTime() - b.addedAt.getTime() ||
      a.id.localeCompare(b.id),
  );

// The Topics the viewer sees, in the Household's order.
const visibleTo = (topics: readonly Topic[], viewer: Viewer): readonly Topic[] =>
  inOrder(topics).filter((topic) => isVisibleTo(topic, viewer));

const findVisible = (topics: readonly Topic[], viewer: MemberId, id: TopicId) =>
  topics.find((topic) => topic.id === id && isVisibleTo(topic, viewer));

export const toTopicView = (topic: Topic): TopicView => ({
  id: topic.id,
  text: topic.text,
  private: topic.private,
  author: topic.author,
});

export const toTopicInbox = (topics: readonly Topic[], viewer: Viewer): TopicInbox => ({
  topics: visibleTo(topics, viewer).map(toTopicView),
});

// What adding decides: the new Topic, stored only while the inbox holds fewer
// than `inboxHoldsAtMost`. The repository checks that as it stores, so two
// adds racing for the last place can't both land.
export type TopicAddition = {
  readonly topic: Topic;
  readonly inboxHoldsAtMost: number;
};

// A new Topic goes to the end of the inbox. The cap counts every Topic the
// Household holds, other Members' Private Topics included. So once a second
// Member is linked (v2), a Member near the cap can infer how many Topics are
// hidden from them, though nothing else about them.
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

// After the repository tried to store an added Topic. Another add may have
// filled the inbox since it was loaded.
export const afterTopicStored = (
  stored: Result<void, "topic-inbox-full">,
  topic: Topic,
): Result<TopicView, "topic-inbox-full"> => (stored.ok ? ok(toTopicView(topic)) : stored);

// What an edit decides: the Topic as it now stands, and the values the
// repository should write, if any differ from what was loaded.
export type TopicEdit = {
  readonly topic: Topic;
  readonly write: TopicWrite | undefined;
};

// Any Member may edit the text of a Topic they see. Only its author may
// change whether it's private: marking another Member's Topic private would
// hide it from everyone but them, without their say.
export const editTopic = (
  topics: readonly Topic[],
  viewer: MemberId,
  id: TopicId,
  changes: TopicChanges,
): Result<TopicEdit, Exclude<TopicErrors["edit"], "household-not-set-up">> => {
  const topic = findVisible(topics, viewer, id);
  if (!topic) return err("topic-not-found");
  const newPrivate = changes.private === topic.private ? undefined : changes.private;
  if (newPrivate !== undefined && topic.author !== viewer) return err("not-topic-author");

  const write = {
    ...(changes.text !== undefined && changes.text !== topic.text ? { text: changes.text } : {}),
    ...(newPrivate === undefined ? {} : { private: newPrivate }),
  };
  if (Object.keys(write).length === 0) return ok({ topic, write: undefined });
  return ok({ topic: { ...topic, ...write }, write: { id, ...write } });
};

export const removeTopic = (
  topics: readonly Topic[],
  viewer: MemberId,
  id: TopicId,
): Result<TopicId, "topic-not-found"> =>
  findVisible(topics, viewer, id) ? ok(id) : err("topic-not-found");

// What a reorder decides: the viewer's inbox in its new order, and the
// positions that change.
export type TopicReorder = {
  readonly inbox: readonly Topic[];
  readonly writes: readonly TopicPosition[];
};

// The viewer orders the Topics they see, and must name exactly those. Topics
// hidden from them keep their places in the Household's order, so another
// Member's Private Topic stays where its author put it. Every Topic is then
// numbered from 0, which also separates any that shared a position.
export const reorderTopics = (
  topics: readonly Topic[],
  viewer: MemberId,
  order: readonly TopicId[],
): Result<TopicReorder, "order-out-of-date"> => {
  const visible = visibleTo(topics, viewer);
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

// The Topics section of the Household's export, as the viewer may see it.
export const topicsExport = (topics: readonly Topic[], viewer: Viewer): ExportedTopic[] =>
  visibleTo(topics, viewer).map((topic) => ({
    ...toTopicView(topic),
    addedAt: topic.addedAt.toISOString(),
  }));
