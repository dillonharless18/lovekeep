import {
  err,
  ok,
  type CoupleChanges,
  type CoupleId,
  type CoupleSetup,
  type CoupleView,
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

export type Couple = {
  readonly id: CoupleId;
  readonly language: Language;
  readonly members: readonly [Member, Member];
};

export type NewCoupleIds = {
  readonly coupleId: CoupleId;
  readonly yourMemberId: MemberId;
  readonly partnerMemberId: MemberId;
};

export const setUpCouple = (input: {
  readonly existing: Couple | undefined;
  readonly ids: NewCoupleIds;
  readonly identity: Identity;
  readonly setup: CoupleSetup;
}): Result<Couple, "couple-already-set-up"> => {
  const { existing, ids, identity, setup } = input;
  if (existing) return err("couple-already-set-up");
  return ok({
    id: ids.coupleId,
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
export const updateCouple = (
  couple: Couple,
  identity: Identity,
  changes: CoupleChanges,
): Couple => {
  const youAreFirst = isLinkedTo(couple.members[0], identity);
  const [you, partner] = youAreFirst
    ? couple.members
    : [couple.members[1], couple.members[0]];
  if (!isLinkedTo(you, identity)) {
    throw new Error("updateCouple called for an identity outside the Couple");
  }

  const updatedYou: Member = { ...you, name: changes.yourName ?? you.name };
  const updatedPartner = withEmail(
    { ...partner, name: changes.partnerName ?? partner.name },
    changes.partnerEmail,
  );

  return {
    ...couple,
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

// The Couple as the signed-in viewer sees it: their own Member is "you".
export const toCoupleView = (couple: Couple, viewer: Identity): CoupleView => ({
  id: couple.id,
  language: couple.language,
  members: [
    toMemberView(couple.members[0], viewer),
    toMemberView(couple.members[1], viewer),
  ],
});

// After the repository stores a new Couple. A setup racing this one may have
// linked the identity first; the creator then already has a Couple.
export const afterCoupleCreated = (
  stored: Result<void, "identity-already-linked">,
  couple: Couple,
  creator: Identity,
): Result<CoupleView, "couple-already-set-up"> =>
  stored.ok ? ok(toCoupleView(couple, creator)) : err("couple-already-set-up");
