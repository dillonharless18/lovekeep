import { ok, type Result } from "@lovekeep/shared";

export type ListDecision<Problem extends string> =
  | { readonly kind: "stay"; readonly problem: Problem }
  | { readonly kind: "load-failed" }
  | { readonly kind: "reload"; readonly problem?: Problem }
  | { readonly kind: "check-session" };

export type AfterRefreshFailed<Problem extends string> = ListDecision<Problem> | { readonly kind: "keep-items" };

export const afterRefreshFailed = <Problem extends string>(
  decision: ListDecision<Problem>,
  items: readonly Listed[] | undefined,
): AfterRefreshFailed<Problem> => (decision.kind === "load-failed" && items ? { kind: "keep-items" } : decision);

export type Listed = { readonly id: string };

export const withAdded = <T extends Listed>(items: readonly T[], added: T): readonly T[] => [
  ...items,
  added,
];

export const withReplaced = <T extends Listed>(items: readonly T[], replaced: T): readonly T[] =>
  items.map((item) => (item.id === replaced.id ? replaced : item));

export const withRemoved = <T extends Listed>(items: readonly T[], id: T["id"]): readonly T[] =>
  items.filter((item) => item.id !== id);

export const goneCountsAsRemoved = <E extends string>(removed: Result<void, E>, gone: NoInfer<E>): Result<void, E> =>
  !removed.ok && removed.error === gone ? ok(undefined) : removed;

export type FailureAbout<Id extends string> = { readonly kind: "adding" } | { readonly kind: "item"; readonly id: Id };

export type ListFailure<Problem extends string, Id extends string> = {
  readonly problem: Problem;
  readonly about?: FailureAbout<Id> | undefined;
};

export const itemAskedAbout = <T extends Listed>(
  items: readonly T[] | undefined,
  asked: T["id"] | undefined,
): T["id"] | undefined => items?.find(({ id }) => id === asked)?.id;

export type ProblemShown<Problem extends string> = {
  readonly atTheTop: Problem | undefined;
  readonly besideTheQuestion: Problem | undefined;
  readonly whereAdding: Problem | undefined;
};

type WhereShown = keyof ProblemShown<string>;

const placeOf = <Id extends string>(about: FailureAbout<Id> | undefined, asked: Id | undefined): WhereShown => {
  if (about?.kind === "adding") return "whereAdding";
  return about?.kind === "item" && about.id === asked ? "besideTheQuestion" : "atTheTop";
};

const shownAt = <Problem extends string>(place: WhereShown, problem: Problem | undefined): ProblemShown<Problem> => ({
  atTheTop: place === "atTheTop" ? problem : undefined,
  besideTheQuestion: place === "besideTheQuestion" ? problem : undefined,
  whereAdding: place === "whereAdding" ? problem : undefined,
});

export const problemShown = <Problem extends string, Id extends string>(
  failure: ListFailure<Problem, Id> | undefined,
  asked: Id | undefined,
): ProblemShown<Problem> => shownAt(placeOf(failure?.about, asked), failure?.problem);

export const failureAfterClosing = <Problem extends string, Id extends string>(
  failure: ListFailure<Problem, Id> | undefined,
  closed: Id | undefined,
): ListFailure<Problem, Id> | undefined => (problemShown(failure, closed).besideTheQuestion ? undefined : failure);

export const failureAfterTopCleared = <Problem extends string, Id extends string>(
  failure: ListFailure<Problem, Id> | undefined,
  asked: Id | undefined,
): ListFailure<Problem, Id> | undefined => (problemShown(failure, asked).atTheTop ? undefined : failure);
