import {
  err,
  ok,
  type HouseholdChanges,
  type HouseholdErrors,
  type HouseholdId,
  type HouseholdSetup,
  type HouseholdView,
  type Language,
  type MemberChanges,
  type MemberChangesError,
  type MemberId,
  type MemberView,
  type NewMember,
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

// Two or more Members, in the Household's order.
export type Members = readonly [Member, Member, ...Member[]];

export type Household = {
  readonly id: HouseholdId;
  readonly language: Language;
  readonly members: Members;
};

export type NewHouseholdIds = {
  readonly householdId: HouseholdId;
  readonly yourMemberId: MemberId;
  // One for each of the setup's other Members, in the same order.
  readonly otherMemberIds: readonly MemberId[];
};

const withEmail = (member: Member, email: string | null | undefined): Member => {
  if (email === undefined) return member;
  const { email: _removed, ...rest } = member;
  return email === null ? rest : { ...rest, email };
};

// The list as a Household's Members, when it holds at least two.
export const asMembers = (list: readonly Member[]): Members | undefined => {
  const [first, second, ...rest] = list;
  return first && second ? [first, second, ...rest] : undefined;
};

// The core never builds a Household of fewer than two, so that is a bug.
const membersOf = (list: readonly Member[]): Members => {
  const members = asMembers(list);
  if (!members) throw new Error("A Household holds at least two Members");
  return members;
};

// The signed-in user becomes the linked first Member, and every other Member
// follows, unlinked, in the order given.
export const setUpHousehold = (input: {
  readonly existing: Household | undefined;
  readonly ids: NewHouseholdIds;
  readonly identity: Identity;
  readonly setup: HouseholdSetup;
}): Result<Household, HouseholdErrors["setUp"]> => {
  const { existing, ids, identity, setup } = input;
  if (existing) return err("household-already-set-up");

  const otherMember = ({ name, email }: NewMember, index: number): Member => {
    const id = ids.otherMemberIds[index];
    if (!id) throw new Error("setUpHousehold needs an id for each other Member");
    return withEmail({ id, name }, email);
  };

  return ok({
    id: ids.householdId,
    language: setup.language,
    // The setup schema guarantees at least one other Member.
    members: membersOf([
      { id: ids.yourMemberId, name: setup.yourName, identity },
      ...setup.otherMembers.map(otherMember),
    ]),
  });
};

export const isLinkedTo = (member: Member, identity: Identity) =>
  member.identity !== undefined && sameIdentity(member.identity, identity);

const applyChanges = (member: Member, changes: MemberChanges | undefined): Member =>
  changes ? withEmail({ ...member, name: changes.name ?? member.name }, changes.email) : member;

// Whether the change gives the Member a different email or removes theirs.
// Sending the email back as it is changes nothing.
const changesEmail = (member: Member, changes: MemberChanges) =>
  changes.email !== undefined && (changes.email ?? undefined) !== member.email;

// A linked Member's email is theirs: only they may change it. An unlinked
// Member's email is kept by the others.
const mayChangeEmailOf = (member: Member, viewer: Identity) =>
  member.identity === undefined || isLinkedTo(member, viewer);

// Each change names its Member by id, so it reaches any Member of the
// Household. Members keep their order.
export const updateHousehold = (
  household: Household,
  viewer: Identity,
  changes: HouseholdChanges,
): Result<Household, MemberChangesError> => {
  const changed = changes.members.map((change) => ({
    change,
    member: household.members.find(({ id }) => id === change.id),
  }));
  if (changed.some(({ member }) => !member)) return err("member-not-in-household");
  const changesAnotherMembersEmail = changed.some(
    ({ member, change }) =>
      member && changesEmail(member, change) && !mayChangeEmailOf(member, viewer),
  );
  if (changesAnotherMembersEmail) return err("email-owned-by-member");

  return ok({
    ...household,
    members: membersOf(
      household.members.map((member) =>
        applyChanges(member, changes.members.find(({ id }) => id === member.id)),
      ),
    ),
  });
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
  members: household.members.map((member) => toMemberView(member, viewer)),
});

// After the repository stores a new Household. A setup racing this one may have
// linked the identity first; the creator then already has a Household.
export const afterHouseholdCreated = (
  stored: Result<void, "identity-already-linked">,
  household: Household,
  creator: Identity,
): Result<HouseholdView, HouseholdErrors["setUp"]> =>
  stored.ok ? ok(toHouseholdView(household, creator)) : err("household-already-set-up");
