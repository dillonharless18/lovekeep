import { err, ok } from "@kin/shared";
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from "expo-audio";
import { File } from "expo-file-system";
import { useMemo } from "react";
import type { AudioRecorder } from "./ports";

const SPEECH_BITS_PER_SECOND = 64_000;

export const speechRecording: RecordingOptions = {
  extension: ".m4a",
  sampleRate: 44_100,
  numberOfChannels: 1,
  bitRate: SPEECH_BITS_PER_SECOND,
  directory: "document",
  android: { outputFormat: "mpeg4", audioEncoder: "aac" },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM },
  web: { mimeType: "audio/webm", bitsPerSecond: SPEECH_BITS_PER_SECOND },
};

export const useExpoAudioRecorder = (): AudioRecorder => {
  const recorder = useAudioRecorder(speechRecording);
  return useMemo(
    () => ({
      start: async () => {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) return err("microphone-denied");
        try {
          await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
          await recorder.prepareToRecordAsync();
          recorder.record();
          return ok(undefined);
        } catch {
          return err("unavailable");
        }
      },
      stop: async () => {
        try {
          await recorder.stop();
          await setAudioModeAsync({ allowsRecording: false });
          return recorder.uri ? ok({ uri: recorder.uri, sizeBytes: new File(recorder.uri).size }) : err("unavailable");
        } catch {
          return err("unavailable");
        }
      },
      discard: async ({ uri }) => {
        try {
          const file = new File(uri);
          if (file.exists) file.delete();
        } catch {
          // Kept on the phone; a later discard tries again.
        }
      },
    }),
    [recorder],
  );
};
