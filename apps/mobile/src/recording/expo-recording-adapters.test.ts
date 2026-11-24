import { RECORDING_BITS_PER_SECOND, type UploadSlotView } from "@kin/shared";
import { renderHook } from "@testing-library/react-native";
import { speechRecording, useExpoAudioRecorder } from "./expo-audio-recorder";
import { expoRecordingUploader } from "./expo-recording-uploader";
import type * as InMemoryExpoRecordingModules from "./in-memory-expo-recording-modules";

// Module mocks: expo-audio and expo-file-system are native and can't run under
// Jest. The stand-ins keep state, and the tests assert on that state.
jest.mock("expo-audio", () => jest.requireActual("./in-memory-expo-recording-modules").audio);
jest.mock("expo-file-system", () => jest.requireActual("./in-memory-expo-recording-modules").fileSystem);

const { standIn } = jest.requireActual<typeof InMemoryExpoRecordingModules>("./in-memory-expo-recording-modules");

const slot: UploadSlotView = {
  url: "https://kinaudio.blob.core.windows.net/meeting-audio-h/m?sig=s",
  method: "PUT",
  headers: { "x-ms-blob-type": "BlockBlob" },
  expiresAt: "2026-11-21T15:15:00.000Z",
};

const recorder = async () => (await renderHook(() => useExpoAudioRecorder())).result.current;

beforeEach(() => {
  standIn.reset();
});

describe("useExpoAudioRecorder", () => {
  it("records speech in mono at a rate within what the API's size limit allows", () => {
    expect(speechRecording.bitRate).toBeLessThanOrEqual(RECORDING_BITS_PER_SECOND);
    expect(speechRecording).toMatchObject({ numberOfChannels: 1, directory: "document" });
  });

  it("records once the microphone is allowed, and hands back the file and its size", async () => {
    const audio = await recorder();
    standIn.recordBytes(48_000);

    expect(await audio.start()).toEqual({ ok: true, value: undefined });
    expect(standIn.isRecording()).toBe(true);
    const stopped = await audio.stop();

    expect(stopped).toEqual({ ok: true, value: { uri: expect.stringMatching(/\.m4a$/), sizeBytes: 48_000 } });
    expect(standIn.isRecording()).toBe(false);
    expect(standIn.inRecordingMode()).toBe(false);
  });

  it("doesn't record when the microphone is refused", async () => {
    standIn.denyMicrophone();

    expect(await (await recorder()).start()).toEqual({ ok: false, error: "microphone-denied" });
    expect(standIn.isRecording()).toBe(false);
  });

  it("removes a discarded recording from the phone, and is quiet about one already gone", async () => {
    standIn.putFile("file:///documents/ExpoAudio/old.m4a", 10);

    await (await recorder()).discard({ uri: "file:///documents/ExpoAudio/old.m4a", sizeBytes: 10 });
    await (await recorder()).discard({ uri: "file:///documents/ExpoAudio/old.m4a", sizeBytes: 10 });

    expect(standIn.filesOnDevice()).toEqual([]);
  });
});

describe("expoRecordingUploader", () => {
  const recording = { uri: "file:///documents/ExpoAudio/recording-1.m4a", sizeBytes: 48_000 };

  beforeEach(() => {
    standIn.putFile(recording.uri, recording.sizeBytes);
  });

  it("sends the whole file straight to the slot, with exactly its method and headers", async () => {
    expect(await expoRecordingUploader.put(recording, slot)).toBe("stored");
    expect(standIn.uploads()).toEqual([{ url: slot.url, method: "PUT", headers: slot.headers, sizeBytes: 48_000 }]);
  });

  it("reads Blob Storage's 403 as a refused slot, so a fresh one is asked for", async () => {
    standIn.answerUploadsWith(403);

    expect(await expoRecordingUploader.put(recording, slot)).toBe("slot-refused");
  });

  it.each([500, new Error("The Internet connection appears to be offline.")])(
    "reads %s as unreachable",
    async (answer) => {
      standIn.answerUploadsWith(answer);

      expect(await expoRecordingUploader.put(recording, slot)).toBe("unreachable");
    },
  );
});
