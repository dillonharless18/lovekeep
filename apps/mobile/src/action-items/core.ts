import {
  err,
  formatWeekdayDayAndYear,
  NewActionItem,
  ok,
  type ActionItemErrors,
  type ActionItemId,
  type ActionItemView,
  type HouseholdView,
  type Language,
  type ListedActionItemView,
  type LocalDate,
  type MemberId,
  type MemberView,
  type Result,
} from "@kin/shared";
import type { ListDecision, ProblemShown } from "../lists/core";
import { dueDay, ownerShown } from "../meetings/core";
import type { RequestFailure } from "../session/core";

export type ListActionItemsError = ActionItemErrors["list"] | RequestFailure;
export type AddActionItemError = ActionItemErrors["add"] | RequestFailure;
export type EditActionItemError = ActionItemErrors["edit"] | RequestFailure;
export type RemoveActionItemError = ActionItemErrors["remove"] | RequestFailure;
export type MarkActionItemDoneError = ActionItemErrors["markDone"] | RequestFailure;
export type ReopenActionItemError = ActionItemErrors["reopen"] | RequestFailure;
export type ChooseActionItemOwnerError = ActionItemErrors["chooseOwner"] | RequestFailure;
export type ActionItemCallError =
  | ListActionItemsError
  | AddActionItemError
  | EditActionItemError
  | RemoveActionItemError
  | ChooseActionItemOwnerError
  | MarkActionItemDoneError
  | ReopenActionItemError;

export type ActionItemFormProblem =
  | "actionItems.textRequired"
  | "actionItems.textTooLong"
  | "actionItems.textInvalid"
  | "actionItems.dueInvalid";

export type ActionItemProblem =
  | ActionItemFormProblem
  | "actionItems.tooMany"
  | "actionItems.gone"
  | "actionItems.fromAMeeting"
  | "actionItems.addedByHand"
  | "common.unreachable";

export type ActionItemForm = {
  readonly text: string;
  readonly owner: MemberId;
  readonly dueOn: string;
};

const EARLIEST_DUE_ON: LocalDate = "2000-01-01";

type Issue = { readonly code: string; readonly path: readonly PropertyKey[] };

const problemWith = (issues: readonly Issue[]): ActionItemFormProblem => {
  const textIssue = issues.find(({ path }) => path[0] === "text");
  switch (textIssue?.code) {
    case undefined:
      return "actionItems.dueInvalid";
    case "too_small":
      return "actionItems.textRequired";
    case "too_big":
      return "actionItems.textTooLong";
    default:
      return "actionItems.textInvalid";
  }
};

export const actionItemFrom = ({ text, owner, dueOn }: ActionItemForm): Result<NewActionItem, ActionItemFormProblem> => {
  const parsed = NewActionItem.safeParse({ text, owner, dueOn: dueOn.trim() || null });
  if (!parsed.success) return err(problemWith(parsed.error.issues));
  const { dueOn: parsedDueOn } = parsed.data;
  return parsedDueOn !== null && parsedDueOn < EARLIEST_DUE_ON ? err("actionItems.dueInvalid") : ok(parsed.data);
};

export type ActionItemAdded = { readonly text: string; readonly ownerName: string };

export const actionItemAdded = (
  justAdded: NewActionItem | undefined,
  household: HouseholdView,
): ActionItemAdded | undefined => {
  const owner = household.members.find(({ id }) => id === justAdded?.owner);
  return justAdded && owner && { text: justAdded.text, ownerName: owner.name };
};

export type ListedActionItem = ListedActionItemView & { readonly done: boolean };

export const asOpen = (actionItem: ListedActionItemView): ListedActionItem => ({ ...actionItem, done: false });

export const formToEdit = ({ addedByHand, text, owner, dueOn }: ListedActionItem): ActionItemForm | undefined =>
  addedByHand && owner?.kind === "member" ? { text, owner: owner.memberId, dueOn: dueOn ?? "" } : undefined;

export const offersOwnerChoice = ({ addedByHand, done }: ListedActionItem): boolean => !addedByHand && !done;

export const isOwnedBy = ({ owner }: ListedActionItem, memberId: MemberId): boolean =>
  owner?.kind === "member" && owner.memberId === memberId;

export const withOwner = (actionItem: ListedActionItem, memberId: MemberId): ListedActionItem => ({
  ...actionItem,
  owner: { kind: "member", memberId },
});

export type ActionItemAction = "undo" | "edit" | "delete";

export const actionsFor = (actionItem: ListedActionItem): readonly ActionItemAction[] => {
  const { addedByHand, done } = actionItem;
  if (!addedByHand) return done ? ["undo"] : [];
  if (done) return ["undo", "delete"];
  return formToEdit(actionItem) ? ["edit", "delete"] : ["delete"];
};

export type ActionItemChange = { readonly id: ActionItemId; readonly kind: Exclude<ActionItemAction, "undo"> };

export const changeShown = (
  actionItems: readonly ListedActionItem[] | undefined,
  change: ActionItemChange | undefined,
): ActionItemChange | undefined => {
  const actionItem = actionItems?.find(({ id }) => id === change?.id);
  return change && actionItem && actionsFor(actionItem).includes(change.kind) ? change : undefined;
};

type ProblemPlaces = Pick<ProblemShown<ActionItemProblem>, "atTheTop" | "besideTheQuestion">;

export const atTheTopUnlessChangeShown = (
  shown: ActionItemChange | undefined,
  { atTheTop, besideTheQuestion }: ProblemPlaces,
): ProblemPlaces =>
  shown ? { atTheTop, besideTheQuestion } : { atTheTop: atTheTop ?? besideTheQuestion, besideTheQuestion: undefined };

export type OwnerGroup = {
  readonly owner: MemberView | undefined;
  readonly openCount: number;
  readonly actionItems: readonly ListedActionItem[];
};

export const openCountOf = (actionItems: readonly ListedActionItem[]): number =>
  actionItems.filter(({ done }) => !done).length;

export const soonestDueFirst = (actionItems: readonly ListedActionItem[]): readonly ListedActionItem[] => [
  ...actionItems.filter(({ dueOn }) => dueOn !== null).sort((a, b) => (a.dueOn ?? "").localeCompare(b.dueOn ?? "")),
  ...actionItems.filter(({ dueOn }) => dueOn === null),
];

export const groupedByOwner = (
  actionItems: readonly ListedActionItem[],
  household: HouseholdView,
): readonly OwnerGroup[] => {
  const ownerOf = (actionItem: ListedActionItem) => {
    const shown = ownerShown(actionItem.owner, household);
    return shown.kind === "member" ? shown.member.id : undefined;
  };
  const groupOf = (owner: MemberView | undefined): OwnerGroup => {
    const owned = actionItems.filter((actionItem) => ownerOf(actionItem) === owner?.id);
    return { owner, openCount: openCountOf(owned), actionItems: soonestDueFirst(owned) };
  };
  const youFirst = [...household.members].sort((a, b) => Number(b.you) - Number(a.you));
  const withoutOwner = groupOf(undefined);
  return [...youFirst.map(groupOf), ...(withoutOwner.actionItems.length > 0 ? [withoutOwner] : [])];
};

export const dueShown = (
  { dueOn }: Pick<ActionItemView, "dueOn">,
  today: LocalDate,
  language: Language,
): string | undefined => {
  if (dueOn === null || dueOn.slice(0, 4) === today.slice(0, 4)) return dueDay({ dueOn }, language);
  return formatWeekdayDayAndYear(dueOn, language);
};

export type ActionItemsDecision = ListDecision<Exclude<ActionItemProblem, ActionItemFormProblem>>;

export const afterActionItemsLoadFailed = (error: ListActionItemsError): ActionItemsDecision =>
  error === "unreachable" ? { kind: "load-failed" } : { kind: "check-session" };

export const afterActionItemCallFailed = (error: ActionItemCallError): ActionItemsDecision => {
  switch (error) {
    case "unreachable":
      return { kind: "stay", problem: "common.unreachable" };
    case "too-many-action-items-added-by-hand":
      return { kind: "stay", problem: "actionItems.tooMany" };
    case "action-item-not-found":
      return { kind: "reload", problem: "actionItems.gone" };
    case "action-item-from-a-meeting":
      return { kind: "reload", problem: "actionItems.fromAMeeting" };
    case "action-item-added-by-hand":
      return { kind: "reload", problem: "actionItems.addedByHand" };
    case "signed-out":
    case "household-not-set-up":
    case "member-not-in-household":
      return { kind: "check-session" };
  }
};
