import { err, ok } from "@lovekeep/shared";
import type { RecorderFailure } from "./core";
import type { AudioRecorder } from "./ports";

export type FakeRecorderOptions = { readonly sizeBytes?: number; readonly refuse?: RecorderFailure; readonly failToStop?: boolean };

type LiveRecorder = { readonly losesTheMicrophone: () => void; readonly losesItsFile: () => void };

const makeFakePhone = () => {
  const onDevice = new Map<string, number>();
  const recorders = new Set<LiveRecorder>();
  let made = 0;
  return {
    onDevice,
    recorders,
    nextUri: () => {
      made += 1;
      return `file:///fake-recordings/${made}.m4a`;
    },
    turnRecordingOff: () => recorders.forEach((recorder) => recorder.losesTheMicrophone()),
    clearRecordings: () => {
      onDevice.clear();
      recorders.forEach((recorder) => recorder.losesItsFile());
    },
  };
};

export const makeFakeAudioRecorder = (options: FakeRecorderOptions = {}, phone = makeFakePhone()) => {
  let starting = false;
  let everStarted = false;
  let recording = false;
  let pausedBySystem = false;
  let pausedByMember = false;
  let endedByPhone = false;
  const capturing = () => recording && !endedByPhone && !pausedBySystem && !pausedByMember;
  let fileLost = false;
  let nextSizeBytes: number | undefined;
  let decibels: number | undefined;
  let startHeld: Promise<void> | undefined;
  let stopHeld: Promise<void> | undefined;
  let clearHeld: Promise<void> | undefined;
  const { onDevice } = phone;
  phone.recorders.add({
    losesTheMicrophone: () => {
      endedByPhone ||= capturing();
    },
    losesItsFile: () => {
      fileLost = recording;
    },
  });

  const recorder: AudioRecorder = {
    start: async () => {
      starting = true;
      everStarted = true;
      await startHeld;
      starting = false;
      if (options.refuse === "unavailable") phone.turnRecordingOff();
      if (options.refuse) return err(options.refuse);
      fileLost = recording;
      endedByPhone = false;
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
      if (!recording) {
        phone.turnRecordingOff();
        return err("unavailable");
      }
      recording = false;
      await stopHeld;
      pausedBySystem = false;
      pausedByMember = false;
      phone.turnRecordingOff();
      const uri = phone.nextUri();
      const sizeBytes = fileLost || options.failToStop ? 0 : (nextSizeBytes ?? options.sizeBytes ?? 48_000);
      if (!fileLost) onDevice.set(uri, sizeBytes);
      return options.failToStop ? err("unavailable") : ok({ uri, sizeBytes });
    },
    discard: async ({ uri }) => {
      onDevice.delete(uri);
    },
    clearLeftovers: async () => {
      await clearHeld;
      phone.clearRecordings();
    },
    decibels: () => (capturing() ? decibels : undefined),
    capturing,
  };

  return {
    ...recorder,
    isStarting: () => starting,
    hasEverStarted: () => everStarted,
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
    holdClear: () => {
      let release = () => {};
      clearHeld = new Promise<void>((released) => (release = released));
      return () => {
        clearHeld = undefined;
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

export const makeFakeRecordersOnOnePhone = (olderOptions: FakeRecorderOptions = {}) => {
  const phone = makeFakePhone();
  return {
    older: makeFakeAudioRecorder(olderOptions, phone),
    newer: makeFakeAudioRecorder({}, phone),
    newest: makeFakeAudioRecorder({}, phone),
  };
};
