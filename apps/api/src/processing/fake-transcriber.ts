import { err, ok, type Language, type Transcript } from "@lovekeep/shared";
import type { ReadSlot } from "../audio/ports";
import type { Transcriber } from "./ports";

export const makeFakeTranscriber = (
  readAudio: (slot: ReadSlot) => Uint8Array | undefined | Promise<Uint8Array | undefined>,
) => {
  let transcripts: ReadonlyMap<Language, Transcript> = new Map();
  let failing = false;
  let unintelligible: readonly string[] = [];
  const bytesOf = (audio: Uint8Array) => Buffer.from(audio).toString("hex");

  const transcriber: Transcriber = {
    transcribe: async ({ audio, language }) => {
      const transcript = transcripts.get(language);
      const read = await readAudio(audio);
      if (failing || !transcript || !read || unintelligible.includes(bytesOf(read))) return err("transcription-failed");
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
    cantMakeOut: (audio: Uint8Array) => {
      unintelligible = [...unintelligible, bytesOf(audio)];
    },
  };
};

export type FakeTranscriber = ReturnType<typeof makeFakeTranscriber>;
