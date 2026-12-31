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
  type LoveLanguages,
  type MemberChanges,
  type MemberChangesError,
  type MemberId,
  type MemberView,
  type NewMember,
  type Result,
  type TimeZone,
} from "@lovekeep/shared";
import { sameIdentity, type Identity } from "../sessions/core";

export type Member = {
  readonly id: MemberId;
  readonly name: string;
  readonly email?: string;
  readonly loveLanguages?: LoveLanguages;
  readonly identity?: Identity;
};

export type Members = readonly [Member, Member, ...Member[]];

export type Household = {
  readonly id: HouseholdId;
  readonly language: Language;
  readonly timeZone: TimeZone;
  readonly members: Members;
};

export type NewHouseholdIds = {
  readonly householdId: HouseholdId;
  readonly yourMemberId: MemberId;
  readonly otherMemberIds: readonly MemberId[];
};

const withEmail = (member: Member, email: string | null | undefined): Member => {
  if (email === undefined) return member;
  const { email: _removed, ...rest } = member;
  return email === null ? rest : { ...rest, email };
};

export const withLoveLanguages = (member: Member, loveLanguages: LoveLanguages): Member => {
  const { loveLanguages: _replaced, ...rest } = member;
  return loveLanguages.length === 0 ? rest : { ...rest, loveLanguages };
};

export const membersIfAtLeastTwo = (list: readonly Member[]): Members | undefined => {
  const [first, second, ...rest] = list;
  return first && second ? [first, second, ...rest] : undefined;
};

export const membersOrThrow = (list: readonly Member[]): Members => {
  const members = membersIfAtLeastTwo(list);
  if (!members) throw new Error("A Household holds at least two Members");
  return members;
};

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
    timeZone: setup.timeZone,
    members: membersOrThrow([
      withEmail({ id: ids.yourMemberId, name: setup.yourName, identity }, setup.yourEmail),
      ...setup.otherMembers.map(otherMember),
    ]),
  });
};

export const isLinkedTo = (member: Member, identity: Identity) =>
  member.identity !== undefined && sameIdentity(member.identity, identity);

export const hasSameLink = (member: Member | undefined, identity: Identity | undefined) =>
  member?.identity && identity ? sameIdentity(member.identity, identity) : member?.identity === identity;

export const memberIdOf = (household: Household, identity: Identity): MemberId | undefined =>
  household.members.find((member) => isLinkedTo(member, identity))?.id;

export const memberWithId = (household: Household, memberId: MemberId): Member | undefined =>
  household.members.find((member) => member.id === memberId);

export const isMemberOf = (household: Household, memberId: MemberId): boolean =>
  memberWithId(household, memberId) !== undefined;

export const linkedMemberOf = (household: Household, identity: Identity): MemberId => {
  const member = memberIdOf(household, identity);
  if (!member) throw new Error("A Household found by identity has that identity's Member");
  return member;
};

const applyChanges = (member: Member, changes: MemberChanges | undefined): Member =>
  changes ? withEmail({ ...member, name: changes.name ?? member.name }, changes.email) : member;

const isUnlinkedOrLinkedTo = (member: Member, viewer: Identity) =>
  member.identity === undefined || isLinkedTo(member, viewer);

const mayChangeEmailOf = isUnlinkedOrLinkedTo;
const maySetLoveLanguagesOf = isUnlinkedOrLinkedTo;

const differingValuesOf = (member: Member, { name, email }: MemberChanges): MemberChanges | undefined => {
  const write = {
    ...(name !== undefined && name !== member.name ? { name } : {}),
    ...(email !== undefined && changesEmail(member.email, email) ? { email } : {}),
  };
  return Object.keys(write).length > 0 ? { id: member.id, ...write } : undefined;
};

export type HouseholdUpdate = {
  readonly household: Household;
  readonly writes: readonly MemberChanges[];
  readonly timeZoneWrite?: TimeZone;
  readonly timeZoneSet: boolean;
};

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

  const writes = changed.flatMap(({ member, change }) => differingValuesOf(member, change) ?? []);
  const writeTo = new Map(writes.map((write) => [write.id, write]));
  const timeZone = changes.timeZone ?? household.timeZone;
  return ok({
    household: {
      ...household,
      timeZone,
      members: membersOrThrow(
        household.members.map((member) => applyChanges(member, writeTo.get(member.id))),
      ),
    },
    writes,
    ...(timeZone === household.timeZone ? {} : { timeZoneWrite: timeZone }),
    timeZoneSet: changes.timeZone !== undefined,
  });
};

export const setLoveLanguages = (
  household: Household,
  viewer: Identity,
  memberId: MemberId,
  loveLanguages: LoveLanguages,
): Result<Household, "member-not-in-household" | "love-languages-owned-by-member"> => {
  const chooser = memberWithId(household, memberId);
  if (!chooser) return err("member-not-in-household");
  if (!maySetLoveLanguagesOf(chooser, viewer)) return err("love-languages-owned-by-member");
  return ok({
    ...household,
    members: membersOrThrow(
      household.members.map((member) => (member === chooser ? withLoveLanguages(member, loveLanguages) : member)),
    ),
  });
};

const toMemberView = (member: Member, viewer: Identity): MemberView => ({
  id: member.id,
  name: member.name,
  ...(member.email === undefined ? {} : { email: member.email }),
  loveLanguages: member.loveLanguages ?? [],
  linked: member.identity !== undefined,
  you: isLinkedTo(member, viewer),
});

export const toHouseholdView = (household: Household, viewer: Identity): HouseholdView => ({
  id: household.id,
  language: household.language,
  timeZone: household.timeZone,
  members: household.members.map((member) => toMemberView(member, viewer)),
});

export const linkedIdentities = (household: Household): readonly Identity[] =>
  household.members.flatMap(({ identity }) => (identity ? [identity] : []));

export const isLinkedToAnotherThan = (members: readonly Member[], identity: Identity) =>
  members.some((member) => member.identity !== undefined && !isLinkedTo(member, identity));

export type HouseholdDeletion = {
  readonly household: Household | undefined;
  readonly outcome: Result<void, "household-not-set-up">;
};

export const householdDeletionFor = (
  household: Household | undefined,
  caller: Identity,
): Result<HouseholdDeletion, "other-member-linked"> => {
  if (!household) return ok({ household, outcome: err("household-not-set-up") });
  if (isLinkedToAnotherThan(household.members, caller)) return err("other-member-linked");
  return ok({ household, outcome: ok(undefined) });
};

export type ExportSection = {
  readonly module: string;
  readonly data: JsonValue;
};

// The identity a linked Member signs in with stays out of the export: it
// means nothing outside Lovekeep and Apple.
const toExportedMember = (member: Member): ExportedMember => ({
  id: member.id,
  name: member.name,
  ...(member.email === undefined ? {} : { email: member.email }),
  loveLanguages: member.loveLanguages ?? [],
  linked: member.identity !== undefined,
});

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
      timeZone: household.timeZone,
      members: household.members.map(toExportedMember),
    },
    sections: Object.fromEntries(sections.map(({ module, data }) => [module, data])),
  };
};

export const afterHouseholdStoredOrRaced = (
  stored: Result<void, "identity-already-linked">,
  household: Household,
  creator: Identity,
): Result<HouseholdView, HouseholdErrors["setUp"]> =>
  stored.ok ? ok(toHouseholdView(household, creator)) : err("household-already-set-up");
