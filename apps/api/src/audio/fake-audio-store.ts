import type { Clock } from "../clock/ports";
import { containerNameOf, isUnfitSlotExpiry } from "./meeting-audio";
import type { AudioStore, MeetingAudio, UploadSlot } from "./ports";

type IssuedSlot = { readonly container: string; readonly audio: MeetingAudio; readonly expiresAt: Date };
type StoredBlob = { readonly bytes: Uint8Array | undefined; readonly sizeBytes: number; readonly version: string };
type Container = ReadonlyMap<MeetingAudio["meetingId"], StoredBlob>;

const containerOf = (householdId: MeetingAudio["householdId"]) => containerNameOf("fake-audio", householdId);

export const FAKE_AUDIO_UPLOAD_PATH = "/fake-audio-uploads";

const slotPathOf = (url: string) => {
  const parsed = new URL(url, "http://fake-audio.invalid");
  return `${parsed.pathname}${parsed.search}`;
};

export const makeFakeAudioStore = (
  clock: Clock,
  options: { readonly uploadOrigin?: string } = {},
) => {
  const uploadOrigin = options.uploadOrigin ?? "https://audio.fake.invalid";
  let containers: ReadonlyMap<string, Container> = new Map();
  let issued: ReadonlyMap<string, IssuedSlot> = new Map();
  let openSlotsIn: ReadonlyMap<string, MeetingAudio["meetingId"]> = new Map();
  let slotsIssued = 0;
  let versionsWritten = 0;

  const blobOf = (audio: MeetingAudio) => containers.get(containerOf(audio.householdId))?.get(audio.meetingId);
  const withContainer = (name: string, container: Container) => {
    containers = new Map([...containers, [name, container]]);
  };

  const store: AudioStore = {
    uploadSlotFor: async (audio, expiresAt) => {
      if (isUnfitSlotExpiry(expiresAt, clock.now())) {
        throw new Error("An upload slot expires at a real time, within the ceiling");
      }
      const container = containerOf(audio.householdId);
      if (!containers.has(container)) withContainer(container, new Map());
      slotsIssued += 1;
      const path = `${FAKE_AUDIO_UPLOAD_PATH}/${container}/${audio.meetingId}?slot=${slotsIssued}`;
      issued = new Map([...issued, [path, { container, audio, expiresAt }]]);
      openSlotsIn = new Map([...openSlotsIn, [container, audio.meetingId]]);
      const url = `${uploadOrigin}${path}`;
      return { url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt };
    },
    closeUploadSlots: async (audio) => {
      const container = containerOf(audio.householdId);
      if (openSlotsIn.get(container) === audio.meetingId) {
        openSlotsIn = new Map([...openSlotsIn].filter(([name]) => name !== container));
      }
    },
    inspect: async (audio) => {
      const blob = blobOf(audio);
      return blob && { sizeBytes: blob.sizeBytes, version: blob.version };
    },
    get: async (audio, version) => {
      const blob = blobOf(audio);
      if (!blob || (version !== undefined && blob.version !== version)) return undefined;
      if (!blob.bytes) throw new Error("Only a size was uploaded for this audio, through receiveOfSize");
      return blob.bytes;
    },
    delete: async (audio) => {
      const name = containerOf(audio.householdId);
      const container = containers.get(name);
      if (!container) return;
      withContainer(name, new Map([...container].filter(([meetingId]) => meetingId !== audio.meetingId)));
    },
    deleteFor: async (householdId) => {
      containers = new Map([...containers].filter(([name]) => name !== containerOf(householdId)));
      openSlotsIn = new Map([...openSlotsIn].filter(([name]) => name !== containerOf(householdId)));
    },
  };

  const openSlotAt = (slot: Pick<UploadSlot, "url">) => {
    const known = issued.get(slotPathOf(slot.url));
    const open = known && known.expiresAt > clock.now() && openSlotsIn.get(known.container) === known.audio.meetingId;
    return open ? known : undefined;
  };

  const receiveAs = (
    slot: Pick<UploadSlot, "url">,
    bytes: Uint8Array | undefined,
    sizeBytes: number,
  ): "stored" | "refused" => {
    const known = openSlotAt(slot);
    if (!known) return "refused";
    const container = containers.get(known.container);
    if (!container) return "refused";
    versionsWritten += 1;
    const blob: StoredBlob = { bytes, sizeBytes, version: `"fake-${versionsWritten}"` };
    withContainer(known.container, new Map([...container, [known.audio.meetingId, blob]]));
    return "stored";
  };

  return {
    ...store,
    isOpenSlot: (slot: Pick<UploadSlot, "url">) => openSlotAt(slot) !== undefined,
    receive: (slot: Pick<UploadSlot, "url">, audio: Uint8Array) => receiveAs(slot, audio.slice(), audio.byteLength),
    receiveOfSize: (slot: Pick<UploadSlot, "url">, sizeBytes: number) => receiveAs(slot, undefined, sizeBytes),
  };
};

export type FakeAudioStore = ReturnType<typeof makeFakeAudioStore>;
