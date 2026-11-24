import { err, ok } from "@kin/shared";
import type { RecorderFailure } from "./core";
import type { AudioRecorder } from "./ports";

export const makeFakeAudioRecorder = (
  options: { readonly sizeBytes?: number; readonly refuse?: RecorderFailure } = {},
) => {
  let recording = false;
  let made = 0;
  const onDevice = new Map<string, number>();

  const recorder: AudioRecorder = {
    start: async () => {
      if (options.refuse) return err(options.refuse);
      recording = true;
      return ok(undefined);
    },
    stop: async () => {
      if (!recording) return err("unavailable");
      recording = false;
      made += 1;
      const uri = `file:///fake-recordings/${made}.m4a`;
      const sizeBytes = options.sizeBytes ?? 48_000;
      onDevice.set(uri, sizeBytes);
      return ok({ uri, sizeBytes });
    },
    discard: async ({ uri }) => {
      onDevice.delete(uri);
    },
  };

  return {
    ...recorder,
    isRecording: () => recording,
    recordingsOnDevice: () => [...onDevice.keys()],
  };
};

export type FakeAudioRecorder = ReturnType<typeof makeFakeAudioRecorder>;
