import { err, ok, type HouseholdErrors, type HouseholdId, type MemberId, type Result } from "@lovekeep/shared";
import type { Identity } from "../sessions/core";
import { latestConsentGivenAt, type ConsentedMeeting } from "../meetings/core";
import { isLinkedTo, linkedMemberOf, type Household, type Member } from "./core";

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

export const leaving = (input: {
  readonly household: Household;
  readonly identity: Identity;
  readonly latestConsentedMeeting: ConsentedMeeting | undefined;
}): Leaving => ({
  householdId: input.household.id,
  memberId: linkedMemberOf(input.household, input.identity),
  identity: input.identity,
  revealedUpTo: latestConsentGivenAt(input.latestConsentedMeeting),
});

export const afterLeftOrRefused = (left: Result<void, LeaveConflict>): Result<void, HouseholdErrors["leave"]> => {
  if (left.ok) return left;
  return err(left.error === "not-linked" ? "household-not-set-up" : left.error);
};

export const afterLinkedWhileDeleting = <Outcome extends Result<void, HouseholdErrors["delete"]>>(
  left: Result<void, HouseholdErrors["leave"]>,
  outcome: Outcome,
): Outcome | Result<void, "other-member-linked"> => (left.ok ? outcome : err("other-member-linked"));
