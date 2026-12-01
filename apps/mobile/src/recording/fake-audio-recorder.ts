import { err, ok } from "@kin/shared";
import type { RecorderFailure } from "./core";
import type { AudioRecorder } from "./ports";

export const makeFakeAudioRecorder = (
  options: { readonly sizeBytes?: number; readonly refuse?: RecorderFailure; readonly failToStop?: boolean } = {},
) => {
  let recording = false;
  let made = 0;
  let nextSizeBytes: number | undefined;
  let decibels: number | undefined;
  let startHeld: Promise<void> | undefined;
  const onDevice = new Map<string, number>();

  const recorder: AudioRecorder = {
    start: async () => {
      await startHeld;
      if (options.refuse) return err(options.refuse);
      recording = true;
      return ok(undefined);
    },
    stop: async () => {
      if (!recording) return err("unavailable");
      recording = false;
      made += 1;
      const uri = `file:///fake-recordings/${made}.m4a`;
      if (options.failToStop) {
        onDevice.set(uri, 0);
        return err("unavailable");
      }
      const sizeBytes = nextSizeBytes ?? options.sizeBytes ?? 48_000;
      onDevice.set(uri, sizeBytes);
      return ok({ uri, sizeBytes });
    },
    discard: async ({ uri }) => {
      onDevice.delete(uri);
    },
    clearLeftovers: async () => {
      onDevice.clear();
    },
    decibels: () => (recording ? decibels : undefined),
  };

  return {
    ...recorder,
    isRecording: () => recording,
    holdStart: () => {
      let release = () => {};
      startHeld = new Promise<void>((released) => (release = released));
      return () => {
        startHeld = undefined;
        release();
      };
    },
    recordingsOnDevice: () => [...onDevice.keys()],
    nextRecordingHolds: (sizeBytes: number) => {
      nextSizeBytes = sizeBytes;
    },
    meterAt: (reading: number) => {
      decibels = reading;
    },
  };
};

export type FakeAudioRecorder = ReturnType<typeof makeFakeAudioRecorder>;
