import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { expect, vi } from "vitest";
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

const NEWEST_TLS_SETTING = "ssl_max_protocol_version";

export const setNewestTlsOffered = async (server: StartedPostgreSqlContainer, version: "TLSv1.2" | "TLSv1.3") => {
  const run = async (...statements: readonly string[]) => {
    const { output, exitCode } = await server.exec([
      ...["psql", "--username", server.getUsername(), "--dbname", server.getDatabase(), "--tuples-only", "--no-align"],
      ...statements.flatMap((statement) => ["--command", statement]),
    ]);
    if (exitCode !== 0) throw new Error(`The TLS-only Postgres refused a setting: ${output}`);
    return output.trim();
  };
  await run(`alter system set ${NEWEST_TLS_SETTING} = '${version}'`, "select pg_reload_conf()");
  await vi.waitFor(async () => expect(await run(`show ${NEWEST_TLS_SETTING}`)).toBe(version));
};
