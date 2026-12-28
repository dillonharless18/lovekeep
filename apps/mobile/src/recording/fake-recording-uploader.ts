import type { UploadSlotView } from "@lovekeep/shared";
import { makeHold } from "../test-support/hold";
import type { RecordingUploader } from "./ports";

export const makeFakeRecordingUploader = (
  storage: (slot: UploadSlotView, sizeBytes: number) => "stored" | "refused",
) => {
  let reachable = true;
  const puts = makeHold();
  const uploader: RecordingUploader = {
    put: async (recording, slot) => {
      await puts.released();
      if (!reachable) return "unreachable";
      return storage(slot, recording.sizeBytes) === "stored" ? "stored" : "slot-refused";
    },
  };
  return {
    ...uploader,
    setReachable: (value: boolean) => {
      reachable = value;
    },
    holdPuts: puts.hold,
  };
};
