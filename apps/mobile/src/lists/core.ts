export type ListDecision<Problem extends string> =
  | { readonly kind: "stay"; readonly problem: Problem }
  | { readonly kind: "load-failed" }
  | { readonly kind: "reload"; readonly problem?: Problem }
  | { readonly kind: "check-session" };

type Listed = { readonly id: string };

export const withAdded = <T extends Listed>(items: readonly T[], added: T): readonly T[] => [
  ...items,
  added,
];

export const withReplaced = <T extends Listed>(items: readonly T[], replaced: T): readonly T[] =>
  items.map((item) => (item.id === replaced.id ? replaced : item));

export const withRemoved = <T extends Listed>(items: readonly T[], id: T["id"]): readonly T[] =>
  items.filter((item) => item.id !== id);
