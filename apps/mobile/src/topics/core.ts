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

// What a typed Topic and its private switch come to, for adding a Topic or
// saving an edit.
export const topicFrom = (
  text: string,
  isPrivate: boolean,
): Result<NewTopic, "topics.textRequired" | "topics.textTooLong"> => {
  const parsed = NewTopic.safeParse({ text, private: isPrivate });
  if (parsed.success) return ok(parsed.data);
  return err(parsed.error.issues.some(({ code }) => code === "too_big") ? "topics.textTooLong" : "topics.textRequired");
};

// Only a Topic's author decides whether it's private, so only they get the
// switch.
export const canChangePrivacy = (topic: TopicView, you: MemberId): boolean => topic.author === you;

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
// - load-failed: the inbox couldn't load, so offer to try again
// - reload: the inbox changed since it was loaded, so load it again
// - check-session: the session or the Household is gone, so the session
//   finds out where the person belongs
export type TopicsDecision =
  | { readonly kind: "stay"; readonly problem: "common.unreachable" | "topics.inboxFull" }
  | { readonly kind: "load-failed" }
  | { readonly kind: "reload" }
  | { readonly kind: "check-session" };

// After loading the inbox didn't work. Listing fails only for want of Kin, a
// session or a Household.
export const afterTopicsLoadFailed = (error: ListTopicsError): TopicsDecision => {
  switch (error) {
    case "unreachable":
      return { kind: "load-failed" };
    case "signed-out":
    case "household-not-set-up":
      return { kind: "check-session" };
  }
};

// After a change to the inbox didn't work.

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
