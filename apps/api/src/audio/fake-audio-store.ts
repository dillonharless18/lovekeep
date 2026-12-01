import type { Clock } from "../clock/ports";
import { containerNameOf, householdIdIn, isUnfitSlotExpiry } from "./meeting-audio";
import type { AudioStore, MeetingAudio, ReadSlot, UploadSlot } from "./ports";

type IssuedSlot = { readonly container: string; readonly audio: MeetingAudio; readonly expiresAt: Date };
type IssuedReadSlot = { readonly audio: MeetingAudio; readonly version: string; readonly expiresAt: Date };

type StoredBlob = {
  readonly bytes: Uint8Array | undefined;
  readonly sizeBytes: number;
  readonly version: string;
  readonly writtenAt: Date;
};
type Blobs = ReadonlyMap<MeetingAudio["meetingId"], StoredBlob>;
type Container = { readonly uploads: Blobs; readonly kept: Blobs; readonly createdAt: Date };

const lastWrittenAtIn = (container: Container) =>
  new Date(Math.max(container.createdAt.getTime(), ...[...container.uploads.values(), ...container.kept.values()].map(({ writtenAt }) => writtenAt.getTime())));

const CONTAINER_PREFIX = "fake-audio";
const containerOf = (householdId: MeetingAudio["householdId"]) => containerNameOf(CONTAINER_PREFIX, householdId);

export const FAKE_AUDIO_UPLOAD_PATH = "/fake-audio-uploads";
const FAKE_AUDIO_READ_PATH = "/fake-audio-reads";

const slotPathOf = (url: string) => {
  const parsed = new URL(url, "http://fake-audio.invalid");
  return `${parsed.pathname}${parsed.search}`;
};

const without = (blobs: Blobs, meetingId: MeetingAudio["meetingId"]): Blobs =>
  new Map([...blobs].filter(([id]) => id !== meetingId));

export const makeFakeAudioStore = (
  clock: Clock,
  options: { readonly uploadOrigin?: string } = {},
) => {
  const uploadOrigin = options.uploadOrigin ?? "https://audio.fake.invalid";
  let containers: ReadonlyMap<string, Container> = new Map();
  let issued: ReadonlyMap<string, IssuedSlot> = new Map();
  let readSlots: ReadonlyMap<string, IssuedReadSlot> = new Map();
  let slotsIssued = 0;
  let versionsWritten = 0;

  const containerFor = (audio: MeetingAudio) => containers.get(containerOf(audio.householdId));
  const keptAt = (audio: MeetingAudio, version: string) => {
    const kept = containerFor(audio)?.kept.get(audio.meetingId);
    return kept?.version === version ? kept : undefined;
  };
  const withContainer = (name: string, container: Container) => {
    containers = new Map([...containers, [name, container]]);
  };
  const nextVersion = () => {
    versionsWritten += 1;
    return `"fake-${versionsWritten}"`;
  };

  const store: AudioStore = {
    uploadSlotFor: async (audio, expiresAt) => {
      if (isUnfitSlotExpiry(expiresAt, clock.now())) {
        throw new Error("An upload slot expires at a real time, within the ceiling");
      }
      const container = containerOf(audio.householdId);
      if (!containers.has(container)) withContainer(container, { uploads: new Map(), kept: new Map(), createdAt: clock.now() });
      slotsIssued += 1;
      const path = `${FAKE_AUDIO_UPLOAD_PATH}/${container}/${audio.meetingId}?slot=${slotsIssued}`;
      issued = new Map([...issued, [path, { container, audio, expiresAt }]]);
      const url = `${uploadOrigin}${path}`;
      return { url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt };
    },
    inspect: async (audio) => {
      const upload = containerFor(audio)?.uploads.get(audio.meetingId);
      return upload && { sizeBytes: upload.sizeBytes, version: upload.version };
    },
    keep: async (audio, version) => {
      const name = containerOf(audio.householdId);
      const container = containers.get(name);
      const upload = container?.uploads.get(audio.meetingId);
      const alreadyKept = container?.kept.get(audio.meetingId);
      if (alreadyKept) return { sizeBytes: alreadyKept.sizeBytes, version: alreadyKept.version };
      if (!container || upload?.version !== version) return undefined;
      const kept = { ...upload, version: nextVersion(), writtenAt: clock.now() };
      withContainer(name, {
        ...container,
        uploads: without(container.uploads, audio.meetingId),
        kept: new Map([...container.kept, [audio.meetingId, kept]]),
      });
      return { sizeBytes: kept.sizeBytes, version: kept.version };
    },
    get: async (audio, version) => {
      const kept = containerFor(audio)?.kept.get(audio.meetingId);
      if (!kept || (version !== undefined && kept.version !== version)) return undefined;
      if (!kept.bytes) throw new Error("Only a size was uploaded for this audio, through receiveOfSize");
      return kept.bytes;
    },
    readSlotFor: async (audio, version, expiresAt) => {
      if (isUnfitSlotExpiry(expiresAt, clock.now())) {
        throw new Error("A read slot expires at a real time, within the ceiling");
      }
      const kept = keptAt(audio, version);
      if (!kept) return undefined;
      slotsIssued += 1;
      const url = `${uploadOrigin}${FAKE_AUDIO_READ_PATH}/${containerOf(audio.householdId)}/${audio.meetingId}?slot=${slotsIssued}`;
      readSlots = new Map([...readSlots, [url, { audio, version, expiresAt }]]);
      return { url, sizeBytes: kept.sizeBytes, expiresAt };
    },
    clearUploads: async (householdId) => {
      const name = containerOf(householdId);
      const container = containers.get(name);
      if (container) withContainer(name, { ...container, uploads: new Map() });
    },
    deleteUpload: async (audio) => {
      const name = containerOf(audio.householdId);
      const container = containers.get(name);
      if (!container) return;
      withContainer(name, { ...container, uploads: without(container.uploads, audio.meetingId) });
    },
    delete: async (audio) => {
      const name = containerOf(audio.householdId);
      const container = containers.get(name);
      if (!container) return;
      withContainer(name, {
        ...container,
        uploads: without(container.uploads, audio.meetingId),
        kept: without(container.kept, audio.meetingId),
      });
    },
    deleteFor: async (householdId) => {
      containers = new Map([...containers].filter(([name]) => name !== containerOf(householdId)));
    },
    householdsHoldingAudio: async () =>
      [...containers].flatMap(([name, container]) => {
        const householdId = householdIdIn(CONTAINER_PREFIX, name);
        return householdId
          ? [{ householdId, holdsKeptAudio: container.kept.size > 0, lastWrittenAt: lastWrittenAtIn(container) }]
          : [];
      }),
  };

  const openSlotAt = (slot: Pick<UploadSlot, "url">) => {
    const known = issued.get(slotPathOf(slot.url));
    return known && known.expiresAt > clock.now() ? known : undefined;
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
    const upload: StoredBlob = { bytes, sizeBytes, version: nextVersion(), writtenAt: clock.now() };
    withContainer(known.container, {
      ...container,
      uploads: new Map([...container.uploads, [known.audio.meetingId, upload]]),
    });
    return "stored";
  };

  const readThrough = (slot: Pick<ReadSlot, "url">): Uint8Array | undefined => {
    const known = readSlots.get(slot.url);
    if (!known || known.expiresAt <= clock.now()) return undefined;
    return keptAt(known.audio, known.version)?.bytes?.slice();
  };

  return {
    ...store,
    readThrough,
    isOpenSlot: (slot: Pick<UploadSlot, "url">) => openSlotAt(slot) !== undefined,
    receive: (slot: Pick<UploadSlot, "url">, audio: Uint8Array) => receiveAs(slot, audio.slice(), audio.byteLength),
    receiveOfSize: (slot: Pick<UploadSlot, "url">, sizeBytes: number) => receiveAs(slot, undefined, sizeBytes),
  };
};

export type FakeAudioStore = ReturnType<typeof makeFakeAudioStore>;
