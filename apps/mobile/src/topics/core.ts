import {
  err,
  NewTopic,
  ok,
  TopicChanges,
  type HouseholdView,
  type MemberId,
  type Result,
  type TopicErrors,
  type TopicId,
  type TopicView,
} from "@kin/shared";
import type { ListDecision } from "../lists/core";
import { memberColourOf } from "../ui/core";
import type { MemberColour } from "../ui/tokens";
import type { RequestFailure } from "../session/core";

export type ListTopicsError = TopicErrors["list"] | RequestFailure;
export type AddTopicError = TopicErrors["add"] | RequestFailure;
// not-topic-author needs a second linked Member, which v1 can't create.
export type EditTopicError = Exclude<TopicErrors["edit"], "not-topic-author"> | RequestFailure;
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

export const canChangePrivacy = (topic: TopicView, you: MemberId): boolean => topic.author === you;

export type TopicAuthor = { readonly name: string; readonly colour: MemberColour | undefined };

export const topicAuthor = (household: HouseholdView, topic: TopicView): TopicAuthor | undefined => {
  const author = household.members.find(({ id }) => id === topic.author);
  return author && { name: author.name, colour: memberColourOf(household, author.id) };
};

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
