import type { Clock } from "../clock/ports";
import type { AudioStore, MeetingAudio, UploadSlot } from "./ports";

const pathOf = ({ householdId, meetingId }: MeetingAudio) => `${householdId}/${meetingId}`;

type IssuedSlot = { readonly path: string; readonly expiresAt: Date };

export const makeFakeAudioStore = (clock: Clock) => {
  let stored: ReadonlyMap<string, Uint8Array> = new Map();
  let issued: ReadonlyMap<string, IssuedSlot> = new Map();
  let slotsIssued = 0;

  const store: AudioStore = {
    uploadSlotFor: async (audio, expiresAt) => {
      slotsIssued += 1;
      const url = `https://audio.fake.invalid/${pathOf(audio)}?slot=${slotsIssued}`;
      issued = new Map([...issued, [url, { path: pathOf(audio), expiresAt }]]);
      return { url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt };
    },
    has: async (audio) => stored.has(pathOf(audio)),
    get: async (audio) => stored.get(pathOf(audio)),
    delete: async (audio) => {
      stored = new Map([...stored].filter(([path]) => path !== pathOf(audio)));
    },
    deleteFor: async (householdId) => {
      stored = new Map([...stored].filter(([path]) => !path.startsWith(`${householdId}/`)));
    },
  };

  return {
    ...store,
    receive: (slot: UploadSlot, audio: Uint8Array): "stored" | "refused" => {
      const known = issued.get(slot.url);
      if (!known || known.expiresAt <= clock.now()) return "refused";
      stored = new Map([...stored, [known.path, audio.slice()]]);
      return "stored";
    },
  };
};

export type FakeAudioStore = ReturnType<typeof makeFakeAudioStore>;
