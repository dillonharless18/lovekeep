import { err, ok } from "@lovekeep/shared";
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from "expo-audio";
import { Directory, File, Paths } from "expo-file-system";
import { useMemo, useRef } from "react";
import type { AudioRecorder } from "./ports";

const SPEECH_BITS_PER_SECOND = 64_000;

export const speechRecording: RecordingOptions = {
  extension: ".m4a",
  sampleRate: 44_100,
  numberOfChannels: 1,
  bitRate: SPEECH_BITS_PER_SECOND,
  directory: "cache",
  isMeteringEnabled: true,
  android: { outputFormat: "mpeg4", audioEncoder: "aac" },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM },
  web: { mimeType: "audio/webm", bitsPerSecond: SPEECH_BITS_PER_SECOND },
};

const RECORDING_MODE = { allowsRecording: true, allowsBackgroundRecording: true, playsInSilentMode: true } as const;

const EXPO_AUDIO_RECORDING_DIRECTORY = { ios: "ExpoAudio", android: "Audio" } as const;

const removeQuietly = (entry: File | Directory) => {
  try {
    if (entry.exists) entry.delete();
  } catch {
    return;
  }
};

export const clearRecordingLeftovers = async () => {
  for (const name of Object.values(EXPO_AUDIO_RECORDING_DIRECTORY)) removeQuietly(new Directory(Paths.cache, name));
};

export const useExpoAudioRecorder = (): AudioRecorder => {
  const recorder = useAudioRecorder(speechRecording);
  const started = useRef(false);
  return useMemo(
    () => ({
      start: async () => {
        try {
          const permission = await requestRecordingPermissionsAsync();
          if (!permission.granted) return err("microphone-denied");
          await setAudioModeAsync(RECORDING_MODE);
          await recorder.prepareToRecordAsync();
          recorder.record();
          started.current = true;
          return ok(undefined);
        } catch {
          await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false }).catch(() => undefined);
          return err("unavailable");
        }
      },
      pause: async () => {
        try {
          if (!started.current) return err("unavailable");
          recorder.pause();
          return ok(undefined);
        } catch {
          return err("unavailable");
        }
      },
      resume: async () => {
        try {
          if (!started.current) return err("unavailable");
          await setAudioModeAsync(RECORDING_MODE);
          if (!started.current) return err("unavailable");
          recorder.record();
          return ok(undefined);
        } catch {
          return err("unavailable");
        }
      },
      stop: async () => {
        try {
          if (!started.current) return err("unavailable");
          started.current = false;
          // expo-audio releases the recorder once its screen unmounts, and reading any of its properties then throws.
          const { uri } = recorder;
          await recorder.stop();
          return uri ? ok({ uri, sizeBytes: new File(uri).size }) : err("unavailable");
        } catch {
          return err("unavailable");
        } finally {
          await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false }).catch(() => undefined);
        }
      },
      discard: async ({ uri }) => removeQuietly(new File(uri)),
      clearLeftovers: clearRecordingLeftovers,
      decibels: () => {
        try {
          const status = recorder.getStatus();
          return status.isRecording ? status.metering : undefined;
        } catch {
          return undefined;
        }
      },
      capturing: () => {
        try {
          return recorder.getStatus().isRecording;
        } catch {
          return undefined;
        }
      },
    }),
    [recorder],
  );
};
