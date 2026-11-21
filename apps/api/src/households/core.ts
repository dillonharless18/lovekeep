import {
  changesEmail,
  err,
  ok,
  type HouseholdChanges,
  type ExportedMember,
  type HouseholdErrors,
  type HouseholdExport,
  type HouseholdId,
  type JsonValue,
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

// For a list that must hold two or more, such as a Household's Members after
// a change: fewer is a bug.
export const membersOf = (list: readonly Member[]): Members => {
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
      withEmail({ id: ids.yourMemberId, name: setup.yourName, identity }, setup.yourEmail),
      ...setup.otherMembers.map(otherMember),
    ]),
  });
};

export const isLinkedTo = (member: Member, identity: Identity) =>
  member.identity !== undefined && sameIdentity(member.identity, identity);

const applyChanges = (member: Member, changes: MemberChanges | undefined): Member =>
  changes ? withEmail({ ...member, name: changes.name ?? member.name }, changes.email) : member;

// A linked Member's email is theirs: only they may change it. An unlinked
// Member's email is kept by the others.
const mayChangeEmailOf = (member: Member, viewer: Identity) =>
  member.identity === undefined || isLinkedTo(member, viewer);

// The part of a change that differs from the Member as loaded, if any. Values
// sent back as they are aren't written, so an edit made from a stale screen
// can't undo what someone changed after it loaded.
const writeFor = (member: Member, { name, email }: MemberChanges): MemberChanges | undefined => {
  const write = {
    ...(name !== undefined && name !== member.name ? { name } : {}),
    ...(email !== undefined && changesEmail(member.email, email) ? { email } : {}),
  };
  return Object.keys(write).length > 0 ? { id: member.id, ...write } : undefined;
};

// What an edit decides: the Household as it now stands, and the only Member
// values the repository should write.
export type HouseholdUpdate = {
  readonly household: Household;
  readonly writes: readonly MemberChanges[];
};

// Each change names its Member by id, so it reaches any Member of the
// Household. Members keep their order.
export const updateHousehold = (
  household: Household,
  viewer: Identity,
  changes: HouseholdChanges,
): Result<HouseholdUpdate, MemberChangesError> => {
  const changed = changes.members.flatMap((change) => {
    const member = household.members.find(({ id }) => id === change.id);
    return member ? [{ change, member }] : [];
  });
  if (changed.length < changes.members.length) return err("member-not-in-household");
  const changesAnotherMembersEmail = changed.some(
    ({ member, change }) =>
      changesEmail(member.email, change.email) && !mayChangeEmailOf(member, viewer),
  );
  if (changesAnotherMembersEmail) return err("email-owned-by-member");

  const writes = changed.flatMap(({ member, change }) => writeFor(member, change) ?? []);
  const writeTo = new Map(writes.map((write) => [write.id, write]));
  return ok({
    household: {
      ...household,
      members: membersOf(
        household.members.map((member) => applyChanges(member, writeTo.get(member.id))),
      ),
    },
    writes,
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

// The identities the Household's Members sign in with, in Member order.
export const linkedIdentities = (household: Household): readonly Identity[] =>
  household.members.flatMap(({ identity }) => (identity ? [identity] : []));

// What deleting the caller's Household comes to.
// - With a Household: delete its data and the Household, then end the access
//   of every linked Member.
// - Without one: an earlier deletion got as far as removing the Household but
//   not ending access, or there never was one. Either way, end the caller's
//   own access and report there's no Household. Other Members can't be found
//   once the Household is gone, so their access is ended only by the first
//   attempt.
export type HouseholdDeletion = {
  readonly household: Household | undefined;
  readonly endAccessOf: readonly Identity[];
  readonly outcome: Result<void, HouseholdErrors["delete"]>;
};

export const householdDeletionFor = (
  household: Household | undefined,
  caller: Identity,
): HouseholdDeletion =>
  household
    ? { household, endAccessOf: linkedIdentities(household), outcome: ok(undefined) }
    : { household: undefined, endAccessOf: [caller], outcome: err("household-not-set-up") };

// One module's part of a Household's export.
export type ExportSection = {
  readonly module: string;
  readonly data: JsonValue;
};

const toExportedMember = (member: Member): ExportedMember => ({
  id: member.id,
  name: member.name,
  ...(member.email === undefined ? {} : { email: member.email }),
  linked: member.identity !== undefined,
});

// Everything Kin holds for the Household, as one document: the Household and
// its Members, then each other module's section under the module's name. The
// identity a linked Member signs in with stays out: it means nothing outside
// Kin and Apple.
export const toHouseholdExport = (input: {
  readonly household: Household;
  readonly exportedAt: Date;
  readonly sections: readonly ExportSection[];
}): HouseholdExport => {
  const { household, exportedAt, sections } = input;
  const names = sections.map(({ module }) => module);
  if (new Set(names).size !== names.length) {
    throw new Error(`Export sections need distinct names: ${names.join(", ")}`);
  }

  return {
    exportedAt: exportedAt.toISOString(),
    household: {
      id: household.id,
      language: household.language,
      members: household.members.map(toExportedMember),
    },
    sections: Object.fromEntries(sections.map(({ module, data }) => [module, data])),
  };
};

// After the repository stores a new Household. A setup racing this one may have
// linked the identity first; the creator then already has a Household.
export const afterHouseholdCreated = (
  stored: Result<void, "identity-already-linked">,
  household: Household,
  creator: Identity,
): Result<HouseholdView, HouseholdErrors["setUp"]> =>
  stored.ok ? ok(toHouseholdView(household, creator)) : err("household-already-set-up");
