import { File, UploadTask, UploadType } from "expo-file-system";
import type { RecordingUploader } from "./ports";

const BLOB_REFUSES_THE_SLOT = 403;

export const expoRecordingUploader: RecordingUploader = {
  put: async (recording, slot) => {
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
};
