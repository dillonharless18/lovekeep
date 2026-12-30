import { randomBytes } from "node:crypto";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import "./docker-host";
import type { IntegrationProject } from "./integration-project";
import { startContainer } from "./start-container";

declare module "vitest" {
  export interface ProvidedContext {
    readonly postgresServerUrl: string;
  }
}

const MAX_CONNECTIONS = 500;

export default async function startPostgresServer({ provide }: IntegrationProject) {
  const server = await startContainer("Postgres", () =>
    new PostgreSqlContainer("postgres:17-alpine")
      .withPassword(randomBytes(24).toString("hex"))
      .withCommand(["postgres", "-c", `max_connections=${MAX_CONNECTIONS}`])
      .start(),
  );
  provide("postgresServerUrl", server.getConnectionUri());
  return async () => {
    await server.stop();
  };
}
