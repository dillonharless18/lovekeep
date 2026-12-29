import { ok, type Result } from "@lovekeep/shared";
import type { AudioStore, SlotAudio } from "../audio/ports";
import { uploadSlotOf, withNextUploadSlot, type Meeting, type NextUploadSlot } from "./core";
import type { MeetingsRepository } from "./ports";

export type NextUploadSlotDeps = {
  readonly meetingsRepository: Pick<MeetingsRepository, "changeUploadSlot">;
  readonly audioStore: Pick<AudioStore, "deleteEarlier">;
};

export const moveToNextUploadSlot = async (
  { meetingsRepository, audioStore }: NextUploadSlotDeps,
  meeting: Meeting,
  nextSlot: NextUploadSlot,
): Promise<Result<SlotAudio, "upload-slot-changed">> => {
  const { householdId, meetingId, slotNumber } = uploadSlotOf(meeting);
  const changed = await meetingsRepository.changeUploadSlot(householdId, meetingId, { heldNumber: slotNumber, ...nextSlot });
  if (!changed.ok) return changed;
  const next = uploadSlotOf(withNextUploadSlot(meeting, nextSlot));
  await audioStore.deleteEarlier(next);
  return ok(next);
};
