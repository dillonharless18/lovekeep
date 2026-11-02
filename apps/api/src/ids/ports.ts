import type { HouseholdId, MemberId } from "@kin/shared";

export type IdGenerator = {
  readonly newHouseholdId: () => HouseholdId;
  readonly newMemberId: () => MemberId;
};
