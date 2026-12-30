type Tried<Seen> = { readonly kind: "not-tried" } | ({ readonly kind: "answered"; readonly answer: string } & Seen);

export const lateLetGoRecord = (seen: Tried<{ readonly isExposed: boolean; readonly isLeaseOver: boolean }>) => {
  if (seen.kind === "not-tried") return "Late letGo: inconclusive, a take brought nothing";
  if (seen.isLeaseOver) return `Late letGo: ${seen.answer}; inconclusive, the second lease ran out`;
  return `Late letGo: ${seen.answer}; ${seen.isExposed ? "the message was exposed" : "the message stayed hidden"}`;
};

export const lateFinishRecord = (seen: Tried<{ readonly isStillThere: boolean }>) => {
  if (seen.kind === "not-tried") return "Late finish: inconclusive, the first take brought nothing";
  return `Late finish: ${seen.answer}; ${seen.isStillThere ? "the message was still there" : "no later take brought the message"}`;
};
