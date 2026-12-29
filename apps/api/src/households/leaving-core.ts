import { err, ok, type HouseholdId, type MemberId, type Result } from "@lovekeep/shared";
import type { Identity } from "../sessions/core";
import { isLinkedTo, type Member } from "./core";

export type Leaving = {
  readonly householdId: HouseholdId;
  readonly memberId: MemberId;
  readonly identity: Identity;
  readonly revealedUpTo: Date | undefined;
};

export type LeaveConflict = "not-linked" | "last-linked-member";

export const checkMayLeave = (
  members: readonly Member[],
  { memberId, identity }: Pick<Leaving, "memberId" | "identity">,
): Result<void, LeaveConflict> => {
  if (!members.some((member) => member.id === memberId && isLinkedTo(member, identity))) return err("not-linked");
  const someoneStays = members.some((member) => member.id !== memberId && member.identity !== undefined);
  return someoneStays ? ok(undefined) : err("last-linked-member");
};
