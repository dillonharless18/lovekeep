import { BlobServiceClient, RestError, SASProtocol, type ContainerClient } from "@azure/storage-blob";
import type { Clock } from "../clock/ports";
import { containerNameOf, isUnfitSlotExpiry } from "./meeting-audio";
import type { AudioStore, MeetingAudio } from "./ports";

export type BlobAudioStoreConfig = {
  // Holds the storage account's key, which signs every upload slot: never logged or repeated in an error.
  readonly connectionString: string;
  readonly containerPrefix: string;
  readonly emulator?: true;
};

const NOT_FOUND = 404;
const VERSION_CHANGED = 412;

const isAnswered = (error: unknown, status: number) => error instanceof RestError && error.statusCode === status;

const SLOT_PERMISSIONS = "cw";

const openSlotsOnly = async (container: ContainerClient, audio: MeetingAudio) => {
  const { signedIdentifiers } = await container.getAccessPolicy();
  const [only, ...others] = signedIdentifiers;
  if (others.length === 0 && only?.id === audio.meetingId) return;
  await container.setAccessPolicy(undefined, [{ id: audio.meetingId, accessPolicy: { permissions: SLOT_PERMISSIONS } }]);
};

const serviceFrom = (config: BlobAudioStoreConfig) => {
  const unusable = new Error(
    "The audio storage connection string doesn't give an https account-key client (the value isn't shown: it holds a secret)",
  );
  let service: BlobServiceClient;
  try {
    service = BlobServiceClient.fromConnectionString(config.connectionString);
  } catch {
    throw unusable;
  }
  if (!config.emulator && new URL(service.url).protocol !== "https:") throw unusable;
  return service;
};

export const makeBlobAudioStore = (config: BlobAudioStoreConfig, clock: Clock): AudioStore => {
  const service = serviceFrom(config);
  const containerOf = (householdId: MeetingAudio["householdId"]) =>
    service.getContainerClient(containerNameOf(config.containerPrefix, householdId));
  const blobOf = (audio: MeetingAudio) => containerOf(audio.householdId).getBlockBlobClient(audio.meetingId);
  // A slot signs a write credential into the URL, so it travels over TLS
  // unless the composition root names the local emulator, which serves http.
  const protocol = config.emulator ? SASProtocol.HttpsAndHttp : SASProtocol.Https;

  return {
    uploadSlotFor: async (audio, expiresAt) => {
      if (isUnfitSlotExpiry(expiresAt, clock.now())) {
        throw new Error("An upload slot expires at a real time, within the ceiling");
      }
      const container = containerOf(audio.householdId);
      await container.createIfNotExists();
      await openSlotsOnly(container, audio);
      const url = await blobOf(audio).generateSasUrl({ identifier: audio.meetingId, expiresOn: expiresAt, protocol });
      return { url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt };
    },

    closeUploadSlots: async (audio) => {
      const container = containerOf(audio.householdId);
      try {
        const { signedIdentifiers } = await container.getAccessPolicy();
        const others = signedIdentifiers.filter(({ id }) => id !== audio.meetingId);
        if (others.length !== signedIdentifiers.length) await container.setAccessPolicy(undefined, others);
      } catch (error) {
        if (!isAnswered(error, NOT_FOUND)) throw error;
      }
    },

    inspect: async (audio) => {
      try {
        const properties = await blobOf(audio).getProperties();
        if (properties.contentLength === undefined || properties.etag === undefined) {
          throw new Error("Blob Storage answered without a size or an ETag");
        }
        return { sizeBytes: properties.contentLength, version: properties.etag };
      } catch (error) {
        if (isAnswered(error, NOT_FOUND)) return undefined;
        throw error;
      }
    },

    get: async (audio, version) => {
      try {
        const conditions = version === undefined ? {} : { conditions: { ifMatch: version } };
        return new Uint8Array(await blobOf(audio).downloadToBuffer(0, undefined, conditions));
      } catch (error) {
        if (isAnswered(error, NOT_FOUND) || isAnswered(error, VERSION_CHANGED)) return undefined;
        throw error;
      }
    },

    delete: async (audio) => {
      try {
        await blobOf(audio).deleteIfExists({ deleteSnapshots: "include" });
      } catch (error) {
        if (!isAnswered(error, NOT_FOUND)) throw error;
      }
    },

    deleteFor: async (householdId) => {
      await containerOf(householdId).deleteIfExists();
    },
  };
};
