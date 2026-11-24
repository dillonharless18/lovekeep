import type { Clock } from "../clock/ports";
import { blobNameOf, householdPrefixOf, outlivesCeiling } from "./meeting-audio";
import type { AudioStore, UploadSlot } from "./ports";

type IssuedSlot = { readonly name: string; readonly expiresAt: Date };

export const makeFakeAudioStore = (clock: Clock) => {
  let stored: ReadonlyMap<string, Uint8Array> = new Map();
  let issued: ReadonlyMap<string, IssuedSlot> = new Map();
  let slotsIssued = 0;

  const store: AudioStore = {
    uploadSlotFor: async (audio, expiresAt) => {
      if (outlivesCeiling(expiresAt, clock.now())) throw new Error("An upload slot can't outlast the ceiling");
      slotsIssued += 1;
      const url = `https://audio.fake.invalid/${blobNameOf(audio)}?slot=${slotsIssued}`;
      issued = new Map([...issued, [url, { name: blobNameOf(audio), expiresAt }]]);
      return { url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt };
    },
    has: async (audio) => stored.has(blobNameOf(audio)),
    get: async (audio) => stored.get(blobNameOf(audio)),
    delete: async (audio) => {
      stored = new Map([...stored].filter(([name]) => name !== blobNameOf(audio)));
    },
    deleteFor: async (householdId) => {
      stored = new Map([...stored].filter(([name]) => !name.startsWith(householdPrefixOf(householdId))));
    },
  };

  return {
    ...store,
    receive: (slot: Pick<UploadSlot, "url">, audio: Uint8Array): "stored" | "refused" => {
      const known = issued.get(slot.url);
      if (!known || known.expiresAt <= clock.now()) return "refused";
      stored = new Map([...stored, [known.name, audio.slice()]]);
      return "stored";
    },
  };
};

export type FakeAudioStore = ReturnType<typeof makeFakeAudioStore>;
