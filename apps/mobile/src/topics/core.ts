import {
  err,
  NewTopic,
  ok,
  type Result,
  type TopicErrors,
  type TopicId,
  type TopicView,
} from "@kin/shared";
import type { RequestFailure } from "../session/core";

// Why a Topic call to the Kin API failed. The API port returns these, and
// this core decides what each one leads to.
export type ListTopicsError = TopicErrors["list"] | RequestFailure;
export type AddTopicError = TopicErrors["add"] | RequestFailure;
// not-topic-author needs another linked Member's Topic, which arrives with
// v2's partner invite. Until then, the app shows the private switch only on
// the viewer's own Topics, and leaves the error out.
export type EditTopicError = Exclude<TopicErrors["edit"], "not-topic-author"> | RequestFailure;
export type RemoveTopicError = TopicErrors["remove"] | RequestFailure;
export type ReorderTopicsError = TopicErrors["reorder"] | RequestFailure;
export type TopicCallError =
  | ListTopicsError
  | AddTopicError
  | EditTopicError
  | RemoveTopicError
  | ReorderTopicsError;

// Catalog keys for what the inbox tells the person.
export type TopicProblem =
  | "topics.textRequired"
  | "topics.textTooLong"
  | "topics.inboxFull"
  | "common.unreachable";

// What typing a Topic and pressing Add comes to.
export const newTopicFrom = (
  text: string,
  isPrivate: boolean,
): Result<NewTopic, "topics.textRequired" | "topics.textTooLong"> => {
  const parsed = NewTopic.safeParse({ text, private: isPrivate });
  if (parsed.success) return ok(parsed.data);
  return err(parsed.error.issues.some(({ code }) => code === "too_big") ? "topics.textTooLong" : "topics.textRequired");
};

// The inbox's order with one Topic moved a place up or down, or undefined
// when it's already at that end.
export const orderAfterMoving = (
  topics: readonly TopicView[],
  id: TopicId,
  direction: "up" | "down",
): readonly TopicId[] | undefined => {
  const from = topics.findIndex((topic) => topic.id === id);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= topics.length) return undefined;

  const order = topics.map((topic) => topic.id);
  return order.map((topicId, index) => {
    if (index === from) return order[to] ?? topicId;
    if (index === to) return id;
    return topicId;
  });
};

export const withTopicAdded = (topics: readonly TopicView[], added: TopicView) => [...topics, added];

export const withTopicEdited = (topics: readonly TopicView[], edited: TopicView) =>
  topics.map((topic) => (topic.id === edited.id ? edited : topic));

export const withTopicRemoved = (topics: readonly TopicView[], id: TopicId) =>
  topics.filter((topic) => topic.id !== id);

// What follows a Topic call that failed:
// - stay: keep the screen, and tell the person
// - reload: the inbox changed since it was loaded, so load it again
// - check-session: the session or the Household is gone, so the session
//   finds out where the person belongs
export type TopicsDecision =
  | { readonly kind: "stay"; readonly problem: "common.unreachable" | "topics.inboxFull" }
  | { readonly kind: "reload" }
  | { readonly kind: "check-session" };

export const afterTopicCallFailed = (error: TopicCallError): TopicsDecision => {
  switch (error) {
    case "unreachable":
      return { kind: "stay", problem: "common.unreachable" };
    case "topic-inbox-full":
      return { kind: "stay", problem: "topics.inboxFull" };
    case "topic-not-found":
    case "order-out-of-date":
      return { kind: "reload" };
    case "signed-out":
    case "household-not-set-up":
      return { kind: "check-session" };
  }
};
