import { err } from "@lovekeep/shared";
import type { Transcriber } from "./ports";

export const unavailableTranscriber: Transcriber = {
  transcribe: async () => err("transcription-unavailable"),
};
