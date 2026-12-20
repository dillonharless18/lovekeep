import { err, ok, type Language, type Transcript } from "@kin/shared";
import type { ReadSlot } from "../audio/ports";
import type { Transcriber } from "./ports";

export const makeFakeTranscriber = (
  readAudio: (slot: ReadSlot) => Uint8Array | undefined | Promise<Uint8Array | undefined>,
) => {
  let transcripts: ReadonlyMap<Language, Transcript> = new Map();
  let failing = false;

  const transcriber: Transcriber = {
    transcribe: async ({ audio, language }) => {
      const transcript = transcripts.get(language);
      if (failing || !transcript || !(await readAudio(audio))) return err("transcription-failed");
      return ok(transcript);
    },
  };

  return {
    ...transcriber,
    answers: (language: Language, transcript: Transcript) => {
      transcripts = new Map([...transcripts, [language, transcript]]);
    },
    fails: () => {
      failing = true;
    },
    recovers: () => {
      failing = false;
    },
  };
};

export type FakeTranscriber = ReturnType<typeof makeFakeTranscriber>;
