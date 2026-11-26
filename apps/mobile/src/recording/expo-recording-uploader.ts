import { File, UploadTask, UploadType } from "expo-file-system";
import { slotUrlIsSafe } from "./core";
import type { RecordingUploader } from "./ports";

const BLOB_REFUSES_THE_SLOT = 403;

export const makeExpoRecordingUploader = (build: { readonly development: boolean }): RecordingUploader => ({
  put: async (recording, slot) => {
    if (!slotUrlIsSafe(slot.url, build)) return "unreachable";
    const task = new UploadTask(new File(recording.uri), slot.url, {
      httpMethod: slot.method,
      headers: { ...slot.headers },
      uploadType: UploadType.BINARY_CONTENT,
    });
    try {
      const { status } = await task.uploadAsync();
      if (status >= 200 && status < 300) return "stored";
      return status === BLOB_REFUSES_THE_SLOT ? "slot-refused" : "unreachable";
    } catch {
      return "unreachable";
    } finally {
      task.release();
    }
  },
});
