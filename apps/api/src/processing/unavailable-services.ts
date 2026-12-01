import { err } from "@kin/shared";
import type { MeetingAnalyzer, Transcriber } from "./ports";

export const unavailableTranscriber: Transcriber = {
  transcribe: async () => err("transcription-failed"),
};

export const unavailableMeetingAnalyzer: MeetingAnalyzer = {
  analyze: async () => err("analysis-failed"),
};
