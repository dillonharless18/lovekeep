import type { Clock } from "../clock/ports";
import { assertFitSlotExpiry, containerNameOf, householdIdIn } from "./meeting-audio";
import type { AudioStore, MeetingAudio, ReadSlot, UploadSlot } from "./ports";

type IssuedUploadSlot = { readonly container: string; readonly audio: MeetingAudio; readonly expiresAt: Date };
type IssuedReadSlot = { readonly audio: MeetingAudio; readonly expiresAt: Date };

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

const withoutVersion = (blobs: Blobs, meetingId: MeetingAudio["meetingId"], version: string): Blobs =>
  blobs.get(meetingId)?.version === version ? without(blobs, meetingId) : blobs;

const storedOf = (blob: StoredBlob | undefined) => blob && { sizeBytes: blob.sizeBytes, version: blob.version };

export const makeFakeAudioStore = (
  clock: Clock,
  options: { readonly slotOrigin?: string } = {},
) => {
  const slotOrigin = options.slotOrigin ?? "https://audio.fake.invalid";
  let containers: ReadonlyMap<string, Container> = new Map();
  let uploadSlots: ReadonlyMap<string, IssuedUploadSlot> = new Map();
  let readSlots: ReadonlyMap<string, IssuedReadSlot> = new Map();
  let slotsIssued = 0;
  let versionsWritten = 0;

  const containerFor = (audio: MeetingAudio) => containers.get(containerOf(audio.householdId));
  const keptOf = (audio: MeetingAudio) => containerFor(audio)?.kept.get(audio.meetingId);
  const keptAt = (audio: MeetingAudio, version: string) => {
    const kept = keptOf(audio);
    return kept?.version === version ? kept : undefined;
  };
  const withContainer = (name: string, container: Container) => {
    containers = new Map([...containers, [name, container]]);
  };
  const changeContainerOf = (householdId: MeetingAudio["householdId"], change: (container: Container) => Container) => {
    const name = containerOf(householdId);
    const container = containers.get(name);
    if (container) withContainer(name, change(container));
  };
  const bytesOf = (kept: StoredBlob | undefined) => {
    if (kept && !kept.bytes) throw new Error("Only a size was uploaded for this audio, through receiveOfSize");
    return kept?.bytes?.slice();
  };
  const nextVersion = () => {
    versionsWritten += 1;
    return `"fake-${versionsWritten}"`;
  };

  const issueSlotPath = (base: string, audio: MeetingAudio) => {
    slotsIssued += 1;
    return `${base}/${containerOf(audio.householdId)}/${audio.meetingId}?slot=${slotsIssued}`;
  };

  const store: AudioStore = {
    uploadSlotFor: async (audio, expiresAt) => {
      assertFitSlotExpiry(expiresAt, clock.now());
      const container = containerOf(audio.householdId);
      if (!containers.has(container)) withContainer(container, { uploads: new Map(), kept: new Map(), createdAt: clock.now() });
      const path = issueSlotPath(FAKE_AUDIO_UPLOAD_PATH, audio);
      uploadSlots = new Map([...uploadSlots, [path, { container, audio, expiresAt }]]);
      const url = `${slotOrigin}${path}`;
      return { url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt };
    },
    inspect: async (audio) => storedOf(containerFor(audio)?.uploads.get(audio.meetingId)),
    inspectKept: async (audio) => storedOf(keptOf(audio)),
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
    get: async (audio, version) => bytesOf(keptAt(audio, version)),
    readSlotFor: async (audio, version, expiresAt) => {
      assertFitSlotExpiry(expiresAt, clock.now());
      const kept = keptAt(audio, version);
      if (!kept) return undefined;
      const path = issueSlotPath(FAKE_AUDIO_READ_PATH, audio);
      readSlots = new Map([...readSlots, [path, { audio, expiresAt }]]);
      return { url: `${slotOrigin}${path}`, sizeBytes: kept.sizeBytes, expiresAt };
    },
    clearUploads: async (householdId, keepingUploadsOf) => {
      changeContainerOf(householdId, (container) => ({
        ...container,
        uploads: new Map([...container.uploads].filter(([id]) => keepingUploadsOf.includes(id))),
      }));
    },
    deleteUpload: async (audio, version) => {
      changeContainerOf(audio.householdId, (container) => ({
        ...container,
        uploads: withoutVersion(container.uploads, audio.meetingId, version),
      }));
    },
    deleteKept: async (audio, version) => {
      changeContainerOf(audio.householdId, (container) => ({
        ...container,
        kept: withoutVersion(container.kept, audio.meetingId, version),
      }));
    },
    delete: async (audio) => {
      changeContainerOf(audio.householdId, (container) => ({
        ...container,
        uploads: without(container.uploads, audio.meetingId),
        kept: without(container.kept, audio.meetingId),
      }));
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
    const known = uploadSlots.get(slotPathOf(slot.url));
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
    const known = readSlots.get(slotPathOf(slot.url));
    if (!known || known.expiresAt <= clock.now()) return undefined;
    return bytesOf(keptOf(known.audio));
  };

  return {
    ...store,
    readThrough,
    uploadOf: (audio: MeetingAudio) => containerFor(audio)?.uploads.get(audio.meetingId),
    keptAudioOf: (audio: MeetingAudio) => bytesOf(keptOf(audio)),
    isOpenSlot: (slot: Pick<UploadSlot, "url">) => openSlotAt(slot) !== undefined,
    receive: (slot: Pick<UploadSlot, "url">, audio: Uint8Array) => receiveAs(slot, audio.slice(), audio.byteLength),
    receiveOfSize: (slot: Pick<UploadSlot, "url">, sizeBytes: number) => receiveAs(slot, undefined, sizeBytes),
  };
};

export type FakeAudioStore = ReturnType<typeof makeFakeAudioStore>;
