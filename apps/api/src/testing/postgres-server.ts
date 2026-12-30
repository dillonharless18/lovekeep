import { PostgreSqlContainer } from "@testcontainers/postgresql";
import "./docker-host";
import { startContainer } from "./start-container";

declare module "vitest" {
  export interface ProvidedContext {
    readonly postgresServerUrl: string;
  }
}

type IntegrationProject = {
  readonly provide: (key: "postgresServerUrl", url: string) => void;
};

const MAX_CONNECTIONS = 500;

export default async function startPostgresServer({ provide }: IntegrationProject) {
  const server = await startContainer("Postgres", () =>
    new PostgreSqlContainer("postgres:17-alpine")
      .withPassword("a-password-no-output-may-show")
      .withCommand(["postgres", "-c", `max_connections=${MAX_CONNECTIONS}`])
      .start(),
  );
  provide("postgresServerUrl", server.getConnectionUri());
  return async () => {
    await server.stop();
  };
}
