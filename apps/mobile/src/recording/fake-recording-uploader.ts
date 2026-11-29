import type { UploadSlotView } from "@kin/shared";
import type { RecordingUploader } from "./ports";

export const makeFakeRecordingUploader = (
  storage: (slot: UploadSlotView, sizeBytes: number) => "stored" | "refused",
) => {
  let reachable = true;
  const uploader: RecordingUploader = {
    put: async (recording, slot) => {
      if (!reachable) return "unreachable";
      return storage(slot, recording.sizeBytes) === "stored" ? "stored" : "slot-refused";
    },
  };
  return {
    ...uploader,
    setReachable: (value: boolean) => {
      reachable = value;
    },
  };
};
