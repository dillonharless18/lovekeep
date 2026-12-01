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
  containerNameOf,
  containerNamesStartWith,
  householdIdIn,
  isUnfitSlotExpiry,
  type HouseholdHoldingAudio,
} from "./meeting-audio";
import type { AudioStore, MeetingAudio, StoredAudio } from "./ports";

export type BlobAudioStoreConfig = StorageAccountConfig & {
  readonly containerPrefix: string;
  readonly httpClient?: IHttpClient;
};

const NOT_FOUND = 404;
const VERSION_CHANGED = 412;
const ALREADY_KEPT = 409;

const isAnswered = (error: unknown, status: number) => error instanceof RestError && error.statusCode === status;

const UPLOADS = "uploads/";

const COPY_POLL_INTERVAL_MS = 500;

const later = (one: Date, other: Date) => (other > one ? other : one);

const audioHeldAmong = (blobs: readonly BlobItem[], createdAt: Date) => {
  const writtenAt = blobs.map(({ properties }) => properties.lastModified);
  return {
    holdsKeptAudio: blobs.some(({ name }) => !name.startsWith(UPLOADS)),
    lastWrittenAt: writtenAt.length === 0 ? createdAt : writtenAt.reduce(later),
  };
};

const blobsIn = async (container: ContainerClient) => {
  const blobs: BlobItem[] = [];
  for await (const blob of container.listBlobsFlat({ includeUncommitedBlobs: true })) blobs.push(blob);
  return blobs;
};

const audioHeldIn = async (container: ContainerClient, createdAt: Date) => {
  try {
    return audioHeldAmong(await blobsIn(container), createdAt);
  } catch (error) {
    if (isAnswered(error, NOT_FOUND)) return undefined;
    throw error;
  }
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
  const keptOf = (audio: MeetingAudio) => containerOf(audio.householdId).getBlockBlobClient(audio.meetingId);
  const uploadOf = (audio: MeetingAudio) =>
    containerOf(audio.householdId).getBlockBlobClient(`${UPLOADS}${audio.meetingId}`);
  const storedAt = async (blob: BlockBlobClient): Promise<StoredAudio | undefined> => {
    try {
      const properties = await blob.getProperties();
      if (properties.contentLength === undefined || properties.etag === undefined) {
        throw new Error("Blob Storage answered without a size or an ETag");
      }
      return { sizeBytes: properties.contentLength, version: properties.etag };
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
  const credentialProtocol = config.emulator ? SASProtocol.HttpsAndHttp : SASProtocol.Https;

  return {
    uploadSlotFor: async (audio, expiresAt) => {
      if (isUnfitSlotExpiry(expiresAt, clock.now())) {
        throw new Error("An upload slot expires at a real time, within the ceiling");
      }
      await containerOf(audio.householdId).createIfNotExists();
      const url = await uploadOf(audio).generateSasUrl({
        permissions: BlobSASPermissions.parse("cw"),
        expiresOn: expiresAt,
        protocol: credentialProtocol,
      });
      return { url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt };
    },

    inspect: async (audio) => storedAt(uploadOf(audio)),

    keep: async (audio, version) => {
      try {
        const copying = await keptOf(audio).beginCopyFromURL(uploadOf(audio).url, {
          sourceConditions: { ifMatch: version },
          conditions: { ifNoneMatch: "*" },
          intervalInMs: COPY_POLL_INTERVAL_MS,
        });
        await copying.pollUntilDone();
      } catch (error) {
        if ([NOT_FOUND, VERSION_CHANGED, ALREADY_KEPT].some((status) => isAnswered(error, status))) {
          return storedAt(keptOf(audio));
        }
        throw error;
      }
      await deleteBlob(uploadOf(audio));
      return storedAt(keptOf(audio));
    },

    get: async (audio, version) => {
      try {
        const conditions = version === undefined ? {} : { conditions: { ifMatch: version } };
        return new Uint8Array(await keptOf(audio).downloadToBuffer(0, undefined, conditions));
      } catch (error) {
        if (isAnswered(error, NOT_FOUND) || isAnswered(error, VERSION_CHANGED)) return undefined;
        throw error;
      }
    },

    readSlotFor: async (audio, version, expiresAt) => {
      if (isUnfitSlotExpiry(expiresAt, clock.now())) {
        throw new Error("A read slot expires at a real time, within the ceiling");
      }
      const kept = await storedAt(keptOf(audio));
      if (kept?.version !== version) return undefined;
      const url = await keptOf(audio).generateSasUrl({
        permissions: BlobSASPermissions.parse("r"),
        expiresOn: expiresAt,
        protocol: credentialProtocol,
      });
      return { url, sizeBytes: kept.sizeBytes, expiresAt };
    },

    clearUploads: async (householdId) => {
      const container = containerOf(householdId);
      if (!(await container.exists())) return;
      for await (const upload of container.listBlobsFlat({ prefix: UPLOADS, includeUncommitedBlobs: true })) {
        const blob = container.getBlockBlobClient(upload.name);
        await blob.upload(new Uint8Array(), 0);
        await deleteBlob(blob);
      }
    },

    deleteUpload: async (audio) => deleteBlob(uploadOf(audio)),

    delete: async (audio) => {
      await deleteBlob(keptOf(audio));
      await deleteBlob(uploadOf(audio));
    },

    deleteFor: async (householdId) => {
      await containerOf(householdId).deleteIfExists();
    },

    householdsHoldingAudio: async () => {
      const holding: HouseholdHoldingAudio[] = [];
      for await (const container of service.listContainers({ prefix: containerNamesStartWith(config.containerPrefix) })) {
        const householdId = householdIdIn(config.containerPrefix, container.name);
        if (!householdId) continue;
        const held = await audioHeldIn(containerOf(householdId), container.properties.lastModified);
        if (held) holding.push({ householdId, ...held });
      }
      return holding;
    },
  };
};
