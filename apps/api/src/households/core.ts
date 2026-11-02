import {
  err,
  ok,
  type HouseholdChanges,
  type HouseholdId,
  type HouseholdSetup,
  type HouseholdView,
  type Language,
  type MemberId,
  type MemberView,
  type Result,
} from "@kin/shared";
import { sameIdentity, type Identity } from "../sessions/core";

// A Member with an identity is linked (signed in on their own device);
// without one, unlinked.
export type Member = {
  readonly id: MemberId;
  readonly name: string;
  readonly email?: string;
  readonly identity?: Identity;
};

export type Household = {
  readonly id: HouseholdId;
  readonly language: Language;
  readonly members: readonly [Member, Member];
};

export type NewHouseholdIds = {
  readonly householdId: HouseholdId;
  readonly yourMemberId: MemberId;
  readonly partnerMemberId: MemberId;
};

export const setUpHousehold = (input: {
  readonly existing: Household | undefined;
  readonly ids: NewHouseholdIds;
  readonly identity: Identity;
  readonly setup: HouseholdSetup;
}): Result<Household, "household-already-set-up"> => {
  const { existing, ids, identity, setup } = input;
  if (existing) return err("household-already-set-up");
  return ok({
    id: ids.householdId,
    language: setup.language,
    members: [
      { id: ids.yourMemberId, name: setup.yourName, identity },
      {
        id: ids.partnerMemberId,
        name: setup.partnerName,
        ...(setup.partnerEmail === undefined ? {} : { email: setup.partnerEmail }),
      },
    ],
  });
};

const withEmail = (member: Member, email: string | null | undefined): Member => {
  if (email === undefined) return member;
  const { email: _removed, ...rest } = member;
  return email === null ? rest : { ...rest, email };
};

export const isLinkedTo = (member: Member, identity: Identity) =>
  member.identity !== undefined && sameIdentity(member.identity, identity);

// "You" is whichever Member the signed-in identity belongs to.
export const updateHousehold = (
  household: Household,
  identity: Identity,
  changes: HouseholdChanges,
): Household => {
  const youAreFirst = isLinkedTo(household.members[0], identity);
  const [you, partner] = youAreFirst
    ? household.members
    : [household.members[1], household.members[0]];
  if (!isLinkedTo(you, identity)) {
    throw new Error("updateHousehold called for an identity outside the Household");
  }

  const updatedYou: Member = { ...you, name: changes.yourName ?? you.name };
  const updatedPartner = withEmail(
    { ...partner, name: changes.partnerName ?? partner.name },
    changes.partnerEmail,
  );

  return {
    ...household,
    members: youAreFirst
      ? [updatedYou, updatedPartner]
      : [updatedPartner, updatedYou],
  };
};

const toMemberView = (member: Member, viewer: Identity): MemberView => ({
  id: member.id,
  name: member.name,
  ...(member.email === undefined ? {} : { email: member.email }),
  linked: member.identity !== undefined,
  you: isLinkedTo(member, viewer),
});

// The Household as the signed-in viewer sees it: their own Member is "you".
export const toHouseholdView = (household: Household, viewer: Identity): HouseholdView => ({
  id: household.id,
  language: household.language,
  members: [
    toMemberView(household.members[0], viewer),
    toMemberView(household.members[1], viewer),
  ],
});

// After the repository stores a new Household. A setup racing this one may have
// linked the identity first; the creator then already has a Household.
export const afterHouseholdCreated = (
  stored: Result<void, "identity-already-linked">,
  household: Household,
  creator: Identity,
): Result<HouseholdView, "household-already-set-up"> =>
  stored.ok ? ok(toHouseholdView(household, creator)) : err("household-already-set-up");
