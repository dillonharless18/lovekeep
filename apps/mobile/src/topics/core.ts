import {
  err,
  NewTopic,
  ok,
  type MemberId,
  type Result,
  type TopicErrors,
  type TopicId,
  type TopicView,
} from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type ListTopicsError = TopicErrors["list"] | RequestFailure;
export type AddTopicError = TopicErrors["add"] | RequestFailure;
// not-topic-author needs a second linked Member, which arrives with v2's partner invite.
export type EditTopicError = Exclude<TopicErrors["edit"], "not-topic-author"> | RequestFailure;
export type RemoveTopicError = TopicErrors["remove"] | RequestFailure;
export type ReorderTopicsError = TopicErrors["reorder"] | RequestFailure;
export type TopicCallError =
  | ListTopicsError
  | AddTopicError
  | EditTopicError
  | RemoveTopicError
  | ReorderTopicsError;

export type TopicProblem =
  | "topics.textRequired"
  | "topics.textTooLong"
  | "topics.inboxFull"
  | "common.unreachable";

export const topicFrom = (
  text: string,
  isPrivate: boolean,
): Result<NewTopic, "topics.textRequired" | "topics.textTooLong"> => {
  const parsed = NewTopic.safeParse({ text, private: isPrivate });
  if (parsed.success) return ok(parsed.data);
  return err(parsed.error.issues.some(({ code }) => code === "too_big") ? "topics.textTooLong" : "topics.textRequired");
};

export const canChangePrivacy = (topic: TopicView, you: MemberId): boolean => topic.author === you;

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

export type TopicsDecision =
  | { readonly kind: "stay"; readonly problem: "common.unreachable" | "topics.inboxFull" }
  | { readonly kind: "load-failed" }
  | { readonly kind: "reload" }
  | { readonly kind: "check-session" };

export const afterTopicsLoadFailed = (error: ListTopicsError): TopicsDecision => {
  switch (error) {
    case "unreachable":
      return { kind: "load-failed" };
    case "signed-out":
    case "household-not-set-up":
      return { kind: "check-session" };
  }
};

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
