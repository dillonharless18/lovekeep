import { PostgreSqlContainer } from "@testcontainers/postgresql";
import "./docker-host";
import { startContainer } from "./start-container";
import type { makeTestCertificates } from "./test-certificates";

const ACCESS_RULES_FILE = "/etc/lovekeep-access-rules.conf";
const ACCESS_RULES = "local all all trust\nhostssl all all all scram-sha-256\n";

export const startTlsOnlyPostgres = (
  { serverCertificateFile, serverKeyFile }: ReturnType<typeof makeTestCertificates>,
  password: string,
) =>
  startContainer("TLS-only Postgres", () =>
    new PostgreSqlContainer("postgres:17-alpine")
      .withPassword(password)
      .withCopyContentToContainer([{ content: ACCESS_RULES, target: ACCESS_RULES_FILE, mode: 0o644 }])
      .withCommand(["postgres", "-c", `hba_file=${ACCESS_RULES_FILE}`])
      .withSSL(serverCertificateFile, serverKeyFile)
      .start(),
  );
