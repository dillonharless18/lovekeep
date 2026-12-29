import {
  BlobSASPermissions,
  BlobServiceClient,
  RestError,
  SASProtocol,
  type BlobItem,
  type BlockBlobClient,
  type ContainerClient,
  type IHttpClient,
} from "@azure/storage-blob";
import { httpsStorageClient, type StorageAccountConfig } from "../azure-storage/https-client";
import type { Clock } from "../clock/ports";
import {
  assertFitSlotExpiry,
  containerNameOf,
  containerNamesStartWith,
  householdIdIn,
  type HeldAudio,
  type HouseholdAudio,
  type MeetingSlot,
} from "./meeting-audio";
import { MeetingId, type HouseholdId } from "@lovekeep/shared";
import type { AudioStore, MeetingAudio, SlotAudio, StoredAudio } from "./ports";

export type BlobAudioStoreConfig = StorageAccountConfig & {
  readonly containerPrefix: string;
  readonly httpClient?: IHttpClient;
};

const NOT_FOUND = 404;
const PRECONDITION_FAILED = 412;
const ALREADY_KEPT = 409;

const isAnswered = (error: unknown, status: number) => error instanceof RestError && error.statusCode === status;

const UPLOADS = "uploads/";
const SLOT_BEFORE_NUMBERS = 0;

// Audio stored before slots had numbers is in slot 0, under a name without one.
const keptNameOf = ({ meetingId, slotNumber }: MeetingSlot) =>
  slotNumber === SLOT_BEFORE_NUMBERS ? meetingId : `${meetingId}/${slotNumber}`;
const uploadNameOf = (slot: MeetingSlot) => `${UPLOADS}${keptNameOf(slot)}`;
const prefixesOf = (meetingId: MeetingAudio["meetingId"]) => [meetingId, `${UPLOADS}${meetingId}`];
const slotNamed = (blobName: string) => {
  const [meetingId, slotNumber = SLOT_BEFORE_NUMBERS] = blobName.replace(UPLOADS, "").split("/");
  return { meetingId, slotNumber: Number(slotNumber) };
};

const COPY_POLL_INTERVAL_MS = 500;

const later = (one: Date, other: Date) => (other > one ? other : one);

const audioNamed = (blobName: string): HeldAudio | undefined => {
  const { meetingId, slotNumber } = slotNamed(blobName);
  const parsed = MeetingId.safeParse(meetingId);
  return parsed.success && Number.isInteger(slotNumber)
    ? { meetingId: parsed.data, slotNumber, isKept: !blobName.startsWith(UPLOADS) }
    : undefined;
};

const audioHeldAmong = (blobs: readonly BlobItem[], createdAt: Date): HouseholdAudio => ({
  audio: blobs.flatMap(({ name }) => audioNamed(name) ?? []),
  unreadable: blobs.filter(({ name }) => !audioNamed(name)).length,
  holdsKeptAudio: blobs.some(({ name }) => !name.startsWith(UPLOADS)),
  lastWrittenAt: blobs.map(({ properties }) => properties.lastModified).reduce(later, createdAt),
});

const blobsIn = async (container: ContainerClient) => {
  const blobs: BlobItem[] = [];
  for await (const blob of container.listBlobsFlat({ includeUncommitedBlobs: true })) blobs.push(blob);
  return blobs;
};

const serviceFrom = (config: BlobAudioStoreConfig) =>
  httpsStorageClient({
    purpose: "audio storage",
    connect: () =>
      BlobServiceClient.fromConnectionString(config.connectionString, config.httpClient ? { httpClient: config.httpClient } : {}),
    emulator: config.emulator,
  });

export const makeBlobAudioStore = (config: BlobAudioStoreConfig, clock: Clock): AudioStore => {
  const service = serviceFrom(config);
  const containerOf = (householdId: MeetingAudio["householdId"]) =>
    service.getContainerClient(containerNameOf(config.containerPrefix, householdId));
  const keptOf = (audio: SlotAudio) => containerOf(audio.householdId).getBlockBlobClient(keptNameOf(audio));
  const uploadOf = (audio: SlotAudio) => containerOf(audio.householdId).getBlockBlobClient(uploadNameOf(audio));
  const storedAt = async (blob: BlockBlobClient): Promise<StoredAudio | undefined> => {
    try {
      const properties = await blob.getProperties();
      if (properties.contentLength === undefined) throw new Error("Blob Storage answered without a size");
      return { sizeBytes: properties.contentLength };
    } catch (error) {
      if (isAnswered(error, NOT_FOUND)) return undefined;
      throw error;
    }
  };
  const deleteBlob = async (blob: BlockBlobClient) => {
    try {
      await blob.deleteIfExists({ deleteSnapshots: "include" });
    } catch (error) {
      if (!isAnswered(error, NOT_FOUND)) throw error;
    }
  };
  const deleteBlobs = async (
    householdId: MeetingAudio["householdId"],
    prefix: string,
    isOver: (slot: ReturnType<typeof slotNamed>) => boolean = () => true,
  ) => {
    const container = containerOf(householdId);
    try {
      for await (const { name } of container.listBlobsFlat({ prefix, includeUncommitedBlobs: true })) {
        if (!isOver(slotNamed(name))) continue;
        const blob = container.getBlockBlobClient(name);
        if (name.startsWith(UPLOADS)) await blob.upload(new Uint8Array(), 0);
        await deleteBlob(blob);
      }
    } catch (error) {
      if (!isAnswered(error, NOT_FOUND)) throw error;
    }
  };
  const credentialProtocol = config.emulator ? SASProtocol.HttpsAndHttp : SASProtocol.Https;

  return {
    uploadSlotFor: async (audio, expiresAt) => {
      assertFitSlotExpiry(expiresAt, clock.now());
      await containerOf(audio.householdId).createIfNotExists();
      const url = await uploadOf(audio).generateSasUrl({
        permissions: BlobSASPermissions.parse("cw"),
        expiresOn: expiresAt,
        protocol: credentialProtocol,
      });
      return { url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt };
    },

    inspect: async (audio) => storedAt(uploadOf(audio)),

    keep: async (audio) => {
      try {
        const copying = await keptOf(audio).beginCopyFromURL(uploadOf(audio).url, {
          conditions: { ifNoneMatch: "*" },
          intervalInMs: COPY_POLL_INTERVAL_MS,
        });
        await copying.pollUntilDone();
      } catch (error) {
        if ([NOT_FOUND, PRECONDITION_FAILED, ALREADY_KEPT].some((status) => isAnswered(error, status))) {
          return storedAt(keptOf(audio));
        }
        throw error;
      }
      await deleteBlob(uploadOf(audio));
      return storedAt(keptOf(audio));
    },

    get: async (audio) => {
      try {
        return new Uint8Array(await keptOf(audio).downloadToBuffer());
      } catch (error) {
        if (isAnswered(error, NOT_FOUND)) return undefined;
        throw error;
      }
    },

    readSlotFor: async (audio, expiresAt) => {
      assertFitSlotExpiry(expiresAt, clock.now());
      const kept = await storedAt(keptOf(audio));
      if (!kept) return undefined;
      const url = await keptOf(audio).generateSasUrl({
        permissions: BlobSASPermissions.parse("r"),
        expiresOn: expiresAt,
        protocol: credentialProtocol,
      });
      return { url, sizeBytes: kept.sizeBytes, expiresAt };
    },

    clearUploads: async (householdId, lastSlots) =>
      deleteBlobs(householdId, UPLOADS, ({ meetingId, slotNumber }) =>
        lastSlots.some((last) => last.meetingId === meetingId && slotNumber <= last.slotNumber),
      ),

    deleteEarlier: async ({ householdId, meetingId, slotNumber }) => {
      for (const prefix of prefixesOf(meetingId)) {
        await deleteBlobs(householdId, prefix, (slot) => slot.slotNumber < slotNumber);
      }
    },

    delete: async ({ householdId, meetingId }) => {
      for (const prefix of prefixesOf(meetingId)) await deleteBlobs(householdId, prefix);
    },

    deleteFor: async (householdId) => {
      await containerOf(householdId).deleteIfExists();
    },

    householdsHoldingAudio: async () => {
      const holding: HouseholdId[] = [];
      for await (const container of service.listContainers({ prefix: containerNamesStartWith(config.containerPrefix) })) {
        const householdId = householdIdIn(config.containerPrefix, container.name);
        if (householdId) holding.push(householdId);
      }
      return holding;
    },

    audioHeldFor: async (householdId) => {
      const container = containerOf(householdId);
      try {
        const { lastModified } = await container.getProperties();
        if (!lastModified) throw new Error("Blob Storage answered without when a container was written");
        return audioHeldAmong(await blobsIn(container), lastModified);
      } catch (error) {
        if (isAnswered(error, NOT_FOUND)) return undefined;
        throw error;
      }
    },
  };
};
