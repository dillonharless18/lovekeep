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
} from "@lovekeep/shared";
import type { ListDecision } from "../lists/core";
import type { RequestFailure } from "../session/core";

export type ListTopicsError = TopicErrors["list"] | RequestFailure;
export type AddTopicError = TopicErrors["add"] | RequestFailure;
export type EditTopicError = TopicErrors["edit"] | RequestFailure;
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

export type TopicForm = {
  readonly text: string;
  readonly author: MemberId;
  readonly isPrivate: boolean;
};

export const newTopicForm = (you: MemberId): TopicForm => ({ text: "", author: you, isPrivate: false });

export const canChangePrivacy = ({ author }: Pick<TopicView, "author">, you: MemberId): boolean => author === you;

export const losesPrivacy = (form: TopicForm, you: MemberId): boolean => form.isPrivate && !canChangePrivacy(form, you);

export const topicFrom = (form: TopicForm, you: MemberId): Result<NewTopic, TopicTextProblem> => {
  const { text, author, isPrivate } = form;
  const parsed = NewTopic.safeParse({ text, author, private: isPrivate && canChangePrivacy(form, you) });
  return parsed.success ? ok(parsed.data) : err(problemWith(parsed.error.issues));
};

export type TopicEditing = {
  readonly opened: TopicView;
  readonly text: string;
  readonly isPrivate: boolean;
  readonly alreadySent: TopicChanges;
};

export const editingTopic = (opened: TopicView): TopicEditing => ({
  opened,
  text: opened.text,
  isPrivate: opened.private,
  alreadySent: {},
});

export type TopicSave =
  | { readonly kind: "nothing-to-send" }
  | { readonly kind: "send"; readonly changes: TopicChanges }
  | { readonly kind: "refused"; readonly problem: TopicTextProblem };

const sendsText = ({ opened, text, alreadySent }: TopicEditing) =>
  text.trim() !== opened.text || alreadySent.text !== undefined;

const sendsPrivacy = ({ opened, isPrivate, alreadySent }: TopicEditing, you: MemberId) =>
  canChangePrivacy(opened, you) && (isPrivate || opened.private || alreadySent.private !== undefined);

export const topicSaveFrom = (editing: TopicEditing, you: MemberId): TopicSave => {
  const sendingText = sendsText(editing);
  const sendingPrivacy = sendsPrivacy(editing, you);
  if (!sendingText && !sendingPrivacy) return { kind: "nothing-to-send" };

  const parsed = TopicChanges.safeParse({
    ...(sendingText ? { text: editing.text } : {}),
    ...(sendingPrivacy ? { private: editing.isPrivate } : {}),
  });
  return parsed.success
    ? { kind: "send", changes: parsed.data }
    : { kind: "refused", problem: problemWith(parsed.error.issues) };
};

export type TopicAdded =
  | { readonly kind: "private" }
  | { readonly kind: "named"; readonly text: string }
  | { readonly kind: "from-partner"; readonly text: string; readonly name: string };

export const topicAdded = (
  topics: readonly TopicView[] | undefined,
  justAdded: TopicId | undefined,
  household: HouseholdView,
): TopicAdded | undefined => {
  const topic = topics?.find(({ id }) => id === justAdded);
  if (!topic) return undefined;
  if (topic.private) return { kind: "private" };
  const author = topicAuthor(household, topic);
  return author && !author.you
    ? { kind: "from-partner", text: topic.text, name: author.name }
    : { kind: "named", text: topic.text };
};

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
    case "not-topic-author":
      return { kind: "reload" };
    case "signed-out":
    case "household-not-set-up":
    case "member-not-in-household":
      return { kind: "check-session" };
  }
};
