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

// Every Member, changed by `change`, in the same order.
const mapMembers = (members: Members, change: (member: Member, index: number) => Member): Members => {
  const [first, second, ...rest] = members;
  return [change(first, 0), change(second, 1), ...rest.map((member, i) => change(member, i + 2))];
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

  // The setup schema guarantees at least one other Member.
  const [firstOther, ...laterOthers] = setup.otherMembers;
  if (!firstOther) throw new Error("setUpHousehold needs at least one other Member");
  const otherMember = ({ name, email }: NewMember, index: number): Member => {
    const id = ids.otherMemberIds[index];
    if (!id) throw new Error("setUpHousehold needs an id for each other Member");
    return withEmail({ id, name }, email);
  };

  return ok({
    id: ids.householdId,
    language: setup.language,
    members: [
      { id: ids.yourMemberId, name: setup.yourName, identity },
      otherMember(firstOther, 0),
      ...laterOthers.map((member, index) => otherMember(member, index + 1)),
    ],
  });
};

export const isLinkedTo = (member: Member, identity: Identity) =>
  member.identity !== undefined && sameIdentity(member.identity, identity);

const applyChanges = (member: Member, changes: MemberChanges | undefined): Member =>
  changes ? withEmail({ ...member, name: changes.name ?? member.name }, changes.email) : member;

// Each change names its Member by id, so it reaches any Member of the
// Household. Members keep their order.
export const updateHousehold = (
  household: Household,
  changes: HouseholdChanges,
): Result<Household, MemberChangesError> => {
  const memberIds = new Set(household.members.map(({ id }) => id));
  if (changes.members.some(({ id }) => !memberIds.has(id))) return err("member-not-in-household");

  return ok({
    ...household,
    members: mapMembers(household.members, (member) =>
      applyChanges(member, changes.members.find(({ id }) => id === member.id)),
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
