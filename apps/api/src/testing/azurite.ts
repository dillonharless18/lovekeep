import { AzuriteContainer, type StartedAzuriteContainer } from "@testcontainers/azurite";
import { afterAll, beforeAll } from "vitest";

const AZURITE_IMAGE = "mcr.microsoft.com/azure-storage/azurite:3.35.0";

export const useAzurite = () => {
  let azurite: StartedAzuriteContainer | undefined;
  beforeAll(async () => {
    azurite = await new AzuriteContainer(AZURITE_IMAGE).withInMemoryPersistence().withSkipApiVersionCheck().start();
  });
  afterAll(async () => {
    await azurite?.stop();
  });
  return () => {
    if (!azurite) throw new Error("Azurite hasn't started");
    return azurite.getConnectionString();
  };
};
