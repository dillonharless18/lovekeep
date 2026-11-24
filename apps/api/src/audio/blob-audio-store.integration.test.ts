import { AzuriteContainer, type StartedAzuriteContainer } from "@testcontainers/azurite";
import { afterAll, beforeAll } from "vitest";
import { describeAudioStore } from "./audio-store.shared-suite";
import { makeBlobAudioStore } from "./blob-audio-store";

let azurite: StartedAzuriteContainer;
let containersMade = 0;

beforeAll(async () => {
  azurite = await new AzuriteContainer("mcr.microsoft.com/azure-storage/azurite:3.35.0")
    .withInMemoryPersistence()
    .withSkipApiVersionCheck()
    .start();
});

afterAll(async () => {
  await azurite?.stop();
});

describeAudioStore("Azure Blob Storage on Azurite", async () => {
  containersMade += 1;
  const store = await makeBlobAudioStore({
    connectionString: azurite.getConnectionString(),
    containerName: `meeting-audio-${containersMade}`,
  });
  return {
    store,
    now: () => new Date(),
    upload: async (slot, audio) => {
      const response = await fetch(slot.url, { method: slot.method, headers: slot.headers, body: audio });
      return response.ok ? "stored" : "refused";
    },
  };
});
