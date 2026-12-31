import { MeetingId } from "@lovekeep/shared";
import type { HeldAudio, HouseholdAudio, MeetingSlot } from "./meeting-audio";

export const UPLOADS = "uploads/";
const SLOT_BEFORE_NUMBERS = 0;

export type NamedAudio = { readonly name: string; readonly writtenAt: Date };

// Audio stored before slots had numbers is in slot 0, under a name without one.
export const keptNameOf = ({ meetingId, slotNumber }: MeetingSlot) =>
  slotNumber === SLOT_BEFORE_NUMBERS ? meetingId : `${meetingId}/${slotNumber}`;

export const uploadNameOf = (slot: MeetingSlot) => `${UPLOADS}${keptNameOf(slot)}`;

export const slotNamed = (name: string) => {
  const [meetingId, slotNumber = SLOT_BEFORE_NUMBERS] = name.replace(UPLOADS, "").split("/");
  return { meetingId, slotNumber: Number(slotNumber) };
};

export const audioNamed = (name: string): HeldAudio | undefined => {
  const { meetingId, slotNumber } = slotNamed(name);
  const parsed = MeetingId.safeParse(meetingId);
  if (!parsed.success || !Number.isSafeInteger(slotNumber) || slotNumber < SLOT_BEFORE_NUMBERS) return undefined;
  const slot = { meetingId: parsed.data, slotNumber };
  const isKept = !name.startsWith(UPLOADS);
  const isExactName = name === (isKept ? keptNameOf(slot) : uploadNameOf(slot));
  return isExactName ? { ...slot, isKept } : undefined;
};

const later = (one: Date, other: Date) => (other > one ? other : one);

export const audioHeldAmong = (stored: readonly NamedAudio[], openedAt: Date): HouseholdAudio => ({
  audio: stored.flatMap(({ name }) => audioNamed(name) ?? []),
  unreadable: stored.filter(({ name }) => !audioNamed(name)).length,
  holdsKeptAudio: stored.some(({ name }) => !name.startsWith(UPLOADS)),
  lastWrittenAt: stored.map(({ writtenAt }) => writtenAt).reduce(later, openedAt),
});
