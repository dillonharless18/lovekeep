import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { readMigrateConfig } from "../composition/config";
import { thisMachine } from "../composition/this-machine";
import { runEntryPoint } from "../testing/run-entry-point";
import { makeTestCertificates } from "../testing/test-certificates";
import { startTlsOnlyPostgres } from "../testing/tls-only-postgres";
import { connectDatabase, migrations } from "./database";

const PASSWORD = "p@:/?#%word";
const NAME_ON_THE_CERTIFICATE = "localhost";
const ADDRESS_NOT_ON_THE_CERTIFICATE = "127.0.0.1";

const certificates = makeTestCertificates();
let server: StartedPostgreSqlContainer;

beforeAll(async () => {
  server = await startTlsOnlyPostgres(certificates, PASSWORD);
});

afterAll(async () => {
  certificates.remove();
  await server?.stop();
});

const tlsOnlyDatabase = () => ({
  LOVEKEEP_DATABASE_HOST: NAME_ON_THE_CERTIFICATE,
  LOVEKEEP_DATABASE_PORT: String(server.getPort()),
  LOVEKEEP_DATABASE_NAME: server.getDatabase(),
  LOVEKEEP_DATABASE_USER: server.getUsername(),
  LOVEKEEP_DATABASE_PASSWORD: PASSWORD,
  LOVEKEEP_DATABASE_CA_FILE: certificates.caFile,
});

const databaseWithoutTls = () => {
  const { hostname, port, pathname, username, password } = new URL(inject("postgresServerUrl"));
  return {
    LOVEKEEP_DATABASE_HOST: hostname,
    LOVEKEEP_DATABASE_PORT: port,
    LOVEKEEP_DATABASE_NAME: pathname.slice(1),
    LOVEKEEP_DATABASE_USER: username,
    LOVEKEEP_DATABASE_PASSWORD: password,
    LOVEKEEP_DATABASE_CA_FILE: certificates.caFile,
  };
};

const isConnectionEncrypted = async (settings: Readonly<Record<string, string>>) => {
  const db = connectDatabase(readMigrateConfig(settings, thisMachine).database);
  try {
    const { rows } = await sql<{ ssl: boolean }>`select ssl from pg_stat_ssl where pid = pg_backend_pid()`.execute(db);
    return rows[0]?.ssl;
  } finally {
    await db.destroy();
  }
};

describe("a database named by its parts", () => {
  it("is queried over TLS when its certificate is from the trusted authority and names its host, whatever its password holds", async () => {
    expect(await isConnectionEncrypted(tlsOnlyDatabase())).toBe(true);
  });

  it("is refused when another authority signed its certificate", async () => {
    const settings = { ...tlsOnlyDatabase(), LOVEKEEP_DATABASE_CA_FILE: certificates.otherCaFile };

    await expect(isConnectionEncrypted(settings)).rejects.toMatchObject({ code: "CERT_SIGNATURE_FAILURE" });
  });

  it("is refused when its certificate names another host", async () => {
    const settings = { ...tlsOnlyDatabase(), LOVEKEEP_DATABASE_HOST: ADDRESS_NOT_ON_THE_CERTIFICATE };

    await expect(isConnectionEncrypted(settings)).rejects.toMatchObject({ code: "ERR_TLS_CERT_ALTNAME_INVALID" });
  });

  it("is refused, not reached in the clear, when it offers no TLS", async () => {
    await expect(isConnectionEncrypted(databaseWithoutTls())).rejects.toThrow("The server does not support SSL connections");
  });
});

describe("migrate, given the database by its parts", () => {
  it("migrates over TLS", async () => {
    const { exitCode, output } = await runEntryPoint("src/migrate.ts", ["up"], tlsOnlyDatabase());

    expect({ exitCode, lines: output.split("\n").filter(Boolean) }).toEqual({
      exitCode: 0,
      lines: Object.keys(migrations).sort().map((name) => `Applied ${name}`),
    });
  });

  it.each([
    {
      name: "an untrusted certificate, even where Node is told to accept any",
      settings: () => ({ LOVEKEEP_DATABASE_CA_FILE: certificates.otherCaFile, NODE_TLS_REJECT_UNAUTHORIZED: "0" }),
      reason: "Error CERT_SIGNATURE_FAILURE",
    },
    { name: "a wrong password", settings: () => ({ LOVEKEEP_DATABASE_PASSWORD: `${PASSWORD}-wrong` }), reason: "error 28P01" },
  ])("stops at $name, without showing the password", async ({ settings, reason }) => {
    const { exitCode, output } = await runEntryPoint("src/migrate.ts", ["up"], { ...tlsOnlyDatabase(), ...settings() });

    expect(exitCode).toBe(1);
    expect(output).toContain(`Can't read which migrations the database holds (${reason})`);
    expect(output).not.toContain(PASSWORD);
  });
});
