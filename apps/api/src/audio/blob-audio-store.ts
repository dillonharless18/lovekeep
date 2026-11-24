import { BlobSASPermissions, BlobServiceClient, RestError, SASProtocol } from "@azure/storage-blob";
import type { AudioStore, MeetingAudio } from "./ports";

export type BlobAudioStoreConfig = {
  // Holds the storage account's key, which signs every upload slot: never logged or repeated in an error.
  readonly connectionString: string;
  readonly containerName: string;
};

const NOT_FOUND = 404;

const blobNameOf = ({ householdId, meetingId }: MeetingAudio) => `${householdId}/${meetingId}`;

const householdPrefixOf = (householdId: MeetingAudio["householdId"]) => `${householdId}/`;

export const makeBlobAudioStore = async (config: BlobAudioStoreConfig): Promise<AudioStore> => {
  const container = BlobServiceClient.fromConnectionString(config.connectionString).getContainerClient(
    config.containerName,
  );
  await container.createIfNotExists();
  const blobOf = (audio: MeetingAudio) => container.getBlockBlobClient(blobNameOf(audio));

  return {
    uploadSlotFor: async (audio, expiresAt) => {
      const blob = blobOf(audio);
      const url = await blob.generateSasUrl({
        permissions: BlobSASPermissions.parse("cw"),
        expiresOn: expiresAt,
        protocol: new URL(blob.url).protocol === "https:" ? SASProtocol.Https : SASProtocol.HttpsAndHttp,
      });
      return { url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt };
    },

    has: (audio) => blobOf(audio).exists(),

    get: async (audio) => {
      try {
        return new Uint8Array(await blobOf(audio).downloadToBuffer());
      } catch (error) {
        if (error instanceof RestError && error.statusCode === NOT_FOUND) return undefined;
        throw error;
      }
    },

    delete: async (audio) => {
      await blobOf(audio).deleteIfExists({ deleteSnapshots: "include" });
    },

    deleteFor: async (householdId) => {
      for await (const blob of container.listBlobsFlat({ prefix: householdPrefixOf(householdId) })) {
        await container.getBlobClient(blob.name).deleteIfExists({ deleteSnapshots: "include" });
      }
    },
  };
};
