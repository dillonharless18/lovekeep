import type { CoupleId, CoupleView } from "@huddle/shared";

export type Member = {
  readonly name: string;
};

export type Couple = {
  readonly id: CoupleId;
  readonly members: readonly [Member, Member];
};

export const toCoupleView = (couple: Couple): CoupleView => ({
  id: couple.id,
  memberNames: [couple.members[0].name, couple.members[1].name],
});
