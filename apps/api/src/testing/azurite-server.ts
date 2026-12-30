import { AzuriteContainer } from "@testcontainers/azurite";
import "./docker-host";
import type { IntegrationProject } from "./integration-project";
import { startContainer } from "./start-container";

declare module "vitest" {
  export interface ProvidedContext {
    readonly azuriteConnectionString: string;
  }
}

const AZURITE_IMAGE = "mcr.microsoft.com/azure-storage/azurite:3.35.0";

export default async function startAzurite({ provide }: IntegrationProject) {
  const azurite = await startContainer("Azurite", () =>
    new AzuriteContainer(AZURITE_IMAGE).withInMemoryPersistence().withSkipApiVersionCheck().start(),
  );
  provide("azuriteConnectionString", azurite.getConnectionString());
  return async () => {
    await azurite.stop();
  };
}
