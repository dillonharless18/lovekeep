import { RECORDING_BITS_PER_SECOND, type UploadSlotView } from "@lovekeep/shared";
import { renderHook } from "@testing-library/react-native";
import { speechRecording, useExpoAudioRecorder } from "./expo-audio-recorder";
import { describeAudioRecorder } from "./audio-recorder.shared-suite";
import { makeExpoRecordingUploader } from "./expo-recording-uploader";
import type * as InMemoryExpoRecordingModules from "./in-memory-expo-recording-modules";

// Module mocks: expo-audio and expo-file-system are native and can't run under
// Jest. The stand-ins keep state, and the tests assert on that state.
jest.mock("expo-audio", () => jest.requireActual("./in-memory-expo-recording-modules").audio);
jest.mock("expo-file-system", () => jest.requireActual("./in-memory-expo-recording-modules").fileSystem);

const { audio: expoAudio, standIn } = jest.requireActual<typeof InMemoryExpoRecordingModules>("./in-memory-expo-recording-modules");

const slot: UploadSlotView = {
  slotNumber: 1,
  url: "https://lovekeepaudio.blob.core.windows.net/meeting-audio-h/m?sig=s",
  method: "PUT",
  headers: { "x-ms-blob-type": "BlockBlob" },
  expiresAt: "2026-11-21T15:15:00.000Z",
};

const recorder = async () => (await renderHook(() => useExpoAudioRecorder())).result.current;

beforeEach(() => {
  standIn.reset();
});

describeAudioRecorder("expo-audio over in-memory stand-ins", async () => ({
  recorder: await recorder(),
  otherRecorder: await recorder(),
  recordingsOnDevice: standIn.filesOnDevice,
  nextRecordingHolds: standIn.recordBytes,
  meterAt: standIn.meterAt,
  holdStop: standIn.holdStops,
  systemTakesMicrophone: standIn.pauseForSystem,
  systemGivesMicrophoneBack: standIn.resumeAfterSystem,
}));

describe("useExpoAudioRecorder", () => {
  it("records speech in mono at a rate within what the API's size limit allows, kept out of backups", () => {
    expect(speechRecording.bitRate).toBeLessThanOrEqual(RECORDING_BITS_PER_SECOND);
    expect(speechRecording).toMatchObject({ numberOfChannels: 1, directory: "cache" });
  });

  it("records only in a recording audio mode, and leaves it once stopped", async () => {
    const audio = await recorder();

    await audio.start();
    expect(standIn.isRecording()).toBe(true);
    expect(standIn.inRecordingMode()).toBe(true);
    await audio.stop();

    expect(standIn.isRecording()).toBe(false);
    expect(standIn.inRecordingMode()).toBe(false);
  });

  it("reads a status that throws as no level and no word on capturing, and keeps recording", async () => {
    const audio = await recorder();
    standIn.meterAt(-24);
    await audio.start();
    standIn.failStatusReads();

    expect(audio.decibels()).toBeUndefined();
    expect(audio.capturing()).toBeUndefined();
    expect(standIn.isRecording()).toBe(true);
  });

  it("keeps recording when the app goes to the background, and leaves background recording once stopped", async () => {
    const audio = await recorder();
    await audio.start();

    standIn.goToBackground();

    expect(standIn.isRecording()).toBe(true);
    await audio.stop();
    expect(standIn.recordsInBackground()).toBe(false);
  });

  it("reads a permission request that throws as unavailable, and records nothing", async () => {
    standIn.failPermissionRequests();

    expect(await (await recorder()).start()).toEqual({ ok: false, error: "unavailable" });
    expect(standIn.isRecording()).toBe(false);
  });

  it("leaves the recording audio mode when the recorder can't start", async () => {
    standIn.failPreparing();

    expect(await (await recorder()).start()).toEqual({ ok: false, error: "unavailable" });
    expect(standIn.inRecordingMode()).toBe(false);
  });

  it("leaves the recording audio mode even when the recorder can't stop", async () => {
    const audio = await recorder();
    await audio.start();
    standIn.failStops();

    expect(await audio.stop()).toEqual({ ok: false, error: "unavailable" });
    expect(standIn.inRecordingMode()).toBe(false);
  });

  it("stops a recording the system has paused, and hands back its file", async () => {
    const audio = await recorder();
    standIn.recordBytes(48_000);
    await audio.start();
    standIn.pauseForSystem();

    const stopped = await audio.stop();

    expect(standIn.filesOnDevice()).toHaveLength(1);
    expect(stopped).toEqual({ ok: true, value: { uri: standIn.filesOnDevice()[0], sizeBytes: 48_000 } });
    expect(standIn.isRecording()).toBe(false);
    expect(standIn.inRecordingMode()).toBe(false);
  });

  it("hands back the recording when its screen goes while it stops", async () => {
    const { result, unmount } = await renderHook(() => useExpoAudioRecorder());
    const audio = result.current;
    standIn.recordBytes(48_000);
    await audio.start();
    const stops = standIn.holdStops();

    const stopping = audio.stop();
    await unmount();
    stops();

    expect(await stopping).toEqual({ ok: true, value: { uri: standIn.filesOnDevice()[0], sizeBytes: 48_000 } });
    expect(audio.capturing()).toBeUndefined();
    expect(await audio.stop()).toEqual({ ok: false, error: "unavailable" });
  });

  it("leaves the recording audio mode even with nothing to stop", async () => {
    await expoAudio.setAudioModeAsync({ allowsRecording: true });

    expect(await (await recorder()).stop()).toEqual({ ok: false, error: "unavailable" });
    expect(standIn.inRecordingMode()).toBe(false);
  });

  it("records nothing more when stopped while a resume waits on the audio mode", async () => {
    const audio = await recorder();
    await audio.start();
    await audio.pause();
    const release = standIn.holdAudioModeChanges();

    const resuming = audio.resume();
    const stopping = audio.stop();
    release();

    expect(await resuming).toEqual({ ok: false, error: "unavailable" });
    expect((await stopping).ok).toBe(true);
    expect(standIn.isRecording()).toBe(false);
    expect(standIn.inRecordingMode()).toBe(false);
  });

  it("doesn't record when the microphone is refused", async () => {
    standIn.denyMicrophone();

    expect(await (await recorder()).start()).toEqual({ ok: false, error: "microphone-denied" });
    expect(standIn.isRecording()).toBe(false);
  });

  it("clears only the recordings directories", async () => {
    standIn.putFile("file:///cache/lovekeep-export-2026-11-01.json", 10);
    standIn.putFile("file:///cache/Audio/recording-on-android.m4a", 10);
    standIn.putFile("file:///cache/ExpoAudio/recording-on-ios.m4a", 10);

    await (await recorder()).clearLeftovers();

    expect(standIn.filesOnDevice()).toEqual(["file:///cache/lovekeep-export-2026-11-01.json"]);
  });
});

describe("expoRecordingUploader", () => {
  const recording = { uri: "file:///cache/ExpoAudio/recording-1.m4a", sizeBytes: 48_000 };
  const expoRecordingUploader = makeExpoRecordingUploader({ development: false });

  beforeEach(() => {
    standIn.putFile(recording.uri, recording.sizeBytes);
  });

  it("sends the whole file straight to the slot, with exactly its method and headers", async () => {
    expect(await expoRecordingUploader.put(recording, slot)).toBe("stored");
    expect(standIn.uploads()).toEqual([{ url: slot.url, method: "PUT", headers: slot.headers, sizeBytes: 48_000 }]);
  });

  it("sends nothing to a slot that isn't https, outside a development build", async () => {
    const httpSlot = { ...slot, url: "http://192.168.1.20:3000/fake-audio-uploads/a?slot=1" };

    expect(await expoRecordingUploader.put(recording, httpSlot)).toBe("unreachable");
    expect(standIn.uploads()).toEqual([]);
    expect(await makeExpoRecordingUploader({ development: true }).put(recording, httpSlot)).toBe("stored");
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
