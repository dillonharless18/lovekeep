import { BlobSASPermissions, BlobServiceClient, RestError, SASProtocol } from "@azure/storage-blob";
import type { Clock } from "../clock/ports";
import { blobNameOf, householdPrefixOf, outlivesCeiling } from "./meeting-audio";
import type { AudioStore, MeetingAudio } from "./ports";

export type BlobAudioStoreConfig = {
  // Holds the storage account's key, which signs every upload slot: never logged or repeated in an error.
  readonly connectionString: string;
  readonly containerName: string;
  readonly emulator?: true;
};

const NOT_FOUND = 404;

export const makeBlobAudioStore = async (config: BlobAudioStoreConfig, clock: Clock): Promise<AudioStore> => {
  const container = BlobServiceClient.fromConnectionString(config.connectionString).getContainerClient(
    config.containerName,
  );
  await container.createIfNotExists();
  const blobOf = (audio: MeetingAudio) => container.getBlockBlobClient(blobNameOf(audio));
  // A slot signs a write credential into the URL, so it travels over TLS
  // unless the composition root names the local emulator, which serves http.
  const protocol = config.emulator ? SASProtocol.HttpsAndHttp : SASProtocol.Https;

  return {
    uploadSlotFor: async (audio, expiresAt) => {
      if (outlivesCeiling(expiresAt, clock.now())) throw new Error("An upload slot can't outlast the ceiling");
      const url = await blobOf(audio).generateSasUrl({
        permissions: BlobSASPermissions.parse("cw"),
        expiresOn: expiresAt,
        protocol,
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
