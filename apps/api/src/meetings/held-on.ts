import type { MeetingHeldOn, MemberId, PhoneId } from "@lovekeep/shared";
import { linkedMemberOf, type Household } from "../households/core";
import type { Identity } from "../sessions/core";
import type { ConsentingMember, Meeting } from "./core";

export type MeetingPhone = { readonly memberId: MemberId; readonly phoneId?: PhoneId };

export const phoneOf = (household: Household, identity: Identity, phoneId: PhoneId | undefined): MeetingPhone => ({
  memberId: linkedMemberOf(household, identity),
  ...(phoneId ? { phoneId } : {}),
});

const holderOf = ({ consent, startedOn }: Pick<Meeting, "consent" | "startedOn">): MeetingPhone | undefined =>
  consent && consent.recordingMemberId !== startedOn?.memberId ? { memberId: consent.recordingMemberId } : startedOn;

const areTwoPhones = (one: PhoneId | undefined, other: PhoneId | undefined) =>
  one !== undefined && other !== undefined && one !== other;

export const leavesOutTheHoldersId = (meeting: Pick<Meeting, "consent" | "startedOn">, phone: MeetingPhone) =>
  phone.phoneId === undefined && holderOf(meeting)?.phoneId !== undefined;

export const isTheHoldersOwnPhone = (meeting: Pick<Meeting, "consent" | "startedOn">, phone: MeetingPhone) => {
  const holder = holderOf(meeting);
  return phone.phoneId !== undefined && holder?.memberId === phone.memberId && holder.phoneId === phone.phoneId;
};

export const heldOn = (
  meeting: Pick<Meeting, "consent" | "startedOn">,
  phone: MeetingPhone,
): MeetingHeldOn["kind"] | undefined => {
  const holder = holderOf(meeting);
  if (!holder) return undefined;
  if (holder.memberId !== phone.memberId) return "partners-phone";
  return areTwoPhones(holder.phoneId, phone.phoneId) ? "your-other-phone" : "this-phone";
};

export const heldOnViewFor = (
  meeting: Meeting,
  phone: MeetingPhone,
  members: readonly ConsentingMember[],
): { readonly heldOn?: MeetingHeldOn } => {
  const kind = meeting.status === "in-progress" ? heldOn(meeting, phone) : undefined;
  if (kind !== "partners-phone") return kind ? { heldOn: { kind } } : {};
  const partner = members.find(({ id }) => id === holderOf(meeting)?.memberId);
  return partner ? { heldOn: { kind, name: partner.name } } : {};
};
