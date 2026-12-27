import { err, ok } from "@lovekeep/shared";
import type { RecorderFailure } from "./core";
import type { AudioRecorder } from "./ports";

export const makeFakeAudioRecorder = (
  options: { readonly sizeBytes?: number; readonly refuse?: RecorderFailure; readonly failToStop?: boolean } = {},
) => {
  let starting = false;
  let recording = false;
  let pausedBySystem = false;
  let pausedByMember = false;
  const capturing = () => recording && !pausedBySystem && !pausedByMember;
  let made = 0;
  let nextSizeBytes: number | undefined;
  let decibels: number | undefined;
  let startHeld: Promise<void> | undefined;
  let stopHeld: Promise<void> | undefined;
  const onDevice = new Map<string, number>();

  const recorder: AudioRecorder = {
    start: async () => {
      starting = true;
      await startHeld;
      starting = false;
      if (options.refuse) return err(options.refuse);
      recording = true;
      return ok(undefined);
    },
    pause: async () => {
      if (!recording) return err("unavailable");
      pausedByMember = true;
      return ok(undefined);
    },
    resume: async () => {
      if (!recording) return err("unavailable");
      pausedByMember = false;
      pausedBySystem = false;
      return ok(undefined);
    },
    stop: async () => {
      if (!recording) return err("unavailable");
      recording = false;
      await stopHeld;
      pausedBySystem = false;
      pausedByMember = false;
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
    decibels: () => (capturing() ? decibels : undefined),
    capturing,
  };

  return {
    ...recorder,
    isStarting: () => starting,
    isRecording: () => recording,
    systemTakesMicrophone: () => {
      pausedBySystem = recording;
    },
    systemGivesMicrophoneBack: () => {
      pausedBySystem = false;
    },
    holdStart: () => {
      let release = () => {};
      startHeld = new Promise<void>((released) => (release = released));
      return () => {
        startHeld = undefined;
        release();
      };
    },
    holdStop: () => {
      let release = () => {};
      stopHeld = new Promise<void>((released) => (release = released));
      return () => {
        stopHeld = undefined;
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
