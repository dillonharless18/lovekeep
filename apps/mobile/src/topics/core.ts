import {
  err,
  NewTopic,
  ok,
  TopicChanges,
  type HouseholdView,
  type MemberId,
  type MemberView,
  type Result,
  type TopicErrors,
  type TopicId,
  type TopicView,
} from "@kin/shared";
import type { ListDecision } from "../lists/core";
import type { RequestFailure } from "../session/core";

export type ListTopicsError = TopicErrors["list"] | RequestFailure;
export type AddTopicError = TopicErrors["add"] | RequestFailure;
type NotPossibleWithOneLinkedMember = "not-topic-author";
export type EditTopicError = Exclude<TopicErrors["edit"], NotPossibleWithOneLinkedMember> | RequestFailure;
export type RemoveTopicError = TopicErrors["remove"] | RequestFailure;
export type ReorderTopicsError = TopicErrors["reorder"] | RequestFailure;
export type TopicCallError =
  | ListTopicsError
  | AddTopicError
  | EditTopicError
  | RemoveTopicError
  | ReorderTopicsError;

export type TopicTextProblem = "topics.textRequired" | "topics.textTooLong" | "topics.textInvalid";

export type TopicProblem = TopicTextProblem | "topics.inboxFull" | "common.unreachable";

const problemWith = (issues: readonly { readonly code: string }[]): TopicTextProblem => {
  if (issues.some(({ code }) => code === "too_big")) return "topics.textTooLong";
  if (issues.some(({ code }) => code === "too_small")) return "topics.textRequired";
  return "topics.textInvalid";
};

export const topicFrom = (
  text: string,
  isPrivate: boolean,
): Result<NewTopic, TopicTextProblem> => {
  const parsed = NewTopic.safeParse({ text, private: isPrivate });
  return parsed.success ? ok(parsed.data) : err(problemWith(parsed.error.issues));
};

export const topicChangesFrom = (
  topic: TopicView,
  text: string,
  isPrivate: boolean,
): Result<TopicChanges, TopicTextProblem> => {
  const parsed = TopicChanges.safeParse({
    ...(text.trim() === topic.text ? {} : { text }),
    private: isPrivate,
  });
  return parsed.success ? ok(parsed.data) : err(problemWith(parsed.error.issues));
};

export type TopicAdded = { readonly kind: "private" } | { readonly kind: "named"; readonly text: string };

export const topicAdded = (
  topics: readonly TopicView[] | undefined,
  justAdded: TopicId | undefined,
): TopicAdded | undefined => {
  const topic = topics?.find(({ id }) => id === justAdded);
  if (!topic) return undefined;
  return topic.private ? { kind: "private" } : { kind: "named", text: topic.text };
};

export const canChangePrivacy = (topic: TopicView, you: MemberId): boolean => topic.author === you;

export const topicAuthor = (household: HouseholdView, topic: TopicView): MemberView | undefined =>
  household.members.find(({ id }) => id === topic.author);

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

export type TopicsDecision = ListDecision<"common.unreachable" | "topics.inboxFull">;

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
