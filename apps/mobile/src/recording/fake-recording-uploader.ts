import type { UploadSlotView } from "@lovekeep/shared";
import type { RecordingUploader } from "./ports";

export const makeFakeRecordingUploader = (
  storage: (slot: UploadSlotView, sizeBytes: number) => "stored" | "refused",
) => {
  let reachable = true;
  let putsHeld: Promise<void> | undefined;
  const uploader: RecordingUploader = {
    put: async (recording, slot) => {
      await putsHeld;
      if (!reachable) return "unreachable";
      return storage(slot, recording.sizeBytes) === "stored" ? "stored" : "slot-refused";
    },
  };
  return {
    ...uploader,
    setReachable: (value: boolean) => {
      reachable = value;
    },
    holdPuts: () => {
      let release = () => {};
      putsHeld = new Promise<void>((released) => (release = released));
      return () => {
        putsHeld = undefined;
        release();
      };
    },
  };
};
