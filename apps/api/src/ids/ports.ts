import type { CoupleId, MemberId } from "@kin/shared";

export type IdGenerator = {
  readonly newCoupleId: () => CoupleId;
  readonly newMemberId: () => MemberId;
};
