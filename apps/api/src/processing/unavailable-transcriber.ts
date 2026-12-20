import { err } from "@kin/shared";
import type { Transcriber } from "./ports";

export const unavailableTranscriber: Transcriber = {
  transcribe: async () => err("transcription-unavailable"),
};
