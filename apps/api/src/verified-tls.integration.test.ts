import { readFileSync } from "node:fs";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { readMigrateConfig } from "./composition/config";
import { makeFakeMachine } from "./composition/fake-machine";
import { thisMachine } from "./composition/this-machine";
import { connectDatabase, migrations } from "./postgres/database";
import { startRecordingRelay } from "./testing/recording-relay";
import { runEntryPoint } from "./testing/run-entry-point";
import { makeTestCertificates } from "./testing/test-certificates";
import { setNewestTlsOffered, startTlsOnlyPostgres } from "./testing/tls-only-postgres";

const PASSWORD = "p@:/?#%word";
const NAME_ON_THE_CERTIFICATE = "localhost";
const ADDRESS_NOT_ON_THE_CERTIFICATE = "127.0.0.1";
const PROTOCOL_VERSION_ALERT = "15030300020246";

let certificates: ReturnType<typeof makeTestCertificates>;
let server: StartedPostgreSqlContainer;

beforeAll(async () => {
  certificates = makeTestCertificates();
  server = await startTlsOnlyPostgres(certificates, PASSWORD);
});

afterAll(async () => {
  certificates?.remove();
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

const tlsVersionOf = async (settings: Readonly<Record<string, string>>, machine = thisMachine) => {
  const db = connectDatabase(readMigrateConfig(settings, machine).database);
  try {
    const { rows } = await sql<{ version: string | null }>`select version from pg_stat_ssl where pid = pg_backend_pid()`.execute(db);
    return rows[0]?.version;
  } finally {
    await db.destroy();
  }
};

describe("a database named by its parts", () => {
  it("is queried over TLS 1.3 when its certificate is from the trusted authority and names its host, whatever its password holds", async () => {
    expect(await tlsVersionOf(tlsOnlyDatabase())).toBe("TLSv1.3");
  });

  it("is trusted through the last authority in a CA file whose certificates have no line break between them", async () => {
    const joined = readFileSync(certificates.unrelatedCaFile, "utf8").trimEnd() + readFileSync(certificates.caFile, "utf8");
    const machine = makeFakeMachine({ files: { [certificates.caFile]: joined } });

    expect(await tlsVersionOf(tlsOnlyDatabase(), machine)).toBe("TLSv1.3");
  });

  it("is refused when another authority signed its certificate", async () => {
    const settings = { ...tlsOnlyDatabase(), LOVEKEEP_DATABASE_CA_FILE: certificates.otherCaFile };

    await expect(tlsVersionOf(settings)).rejects.toMatchObject({ code: "CERT_SIGNATURE_FAILURE" });
  });

  it("is refused when its certificate names another host", async () => {
    const settings = { ...tlsOnlyDatabase(), LOVEKEEP_DATABASE_HOST: ADDRESS_NOT_ON_THE_CERTIFICATE };

    await expect(tlsVersionOf(settings)).rejects.toMatchObject({ code: "ERR_TLS_CERT_ALTNAME_INVALID" });
  });

  it("is refused, not reached in the clear, when it offers no TLS", async () => {
    await expect(tlsVersionOf(databaseWithoutTls())).rejects.toThrow("The server does not support SSL connections");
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

describe("a database that offers nothing newer than TLS 1.2", () => {
  beforeAll(() => setNewestTlsOffered(server, "TLSv1.2"));
  afterAll(() => setNewestTlsOffered(server, "TLSv1.3"));

  it("is refused at its first answer: nothing more is sent, and no older version is tried", async () => {
    const relay = await startRecordingRelay(server.getPort());
    const settings = { ...tlsOnlyDatabase(), LOVEKEEP_DATABASE_PORT: String(relay.port) };

    const attempt = await Promise.allSettled([tlsVersionOf(settings)]);
    const connections = await relay.stop();

    expect(attempt).toMatchObject([{ status: "rejected", reason: { code: "EPROTO" } }]);
    expect(connections).toHaveLength(1);
    expect(connections[0]?.at(-1)).toEqual({ from: "server", hex: PROTOCOL_VERSION_ALERT });
  });

  it("is refused by migrate, even where Node is told to allow older versions", async () => {
    const { exitCode, output } = await runEntryPoint("src/migrate.ts", ["up"], {
      ...tlsOnlyDatabase(),
      NODE_OPTIONS: "--tls-min-v1.0",
    });

    expect(exitCode).toBe(1);
    expect(output).toContain("Can't read which migrations the database holds (Error EPROTO)");
  });
});

describe("the API, given the database by its parts", () => {
  it("reads the schema over TLS, and so refuses to start on a database without its migrations", async () => {
    await server.exec(["createdb", "--username", server.getUsername(), "never_migrated"]);

    const { exitCode, output } = await runEntryPoint("src/main.ts", [], {
      ...tlsOnlyDatabase(),
      LOVEKEEP_DATABASE_NAME: "never_migrated",
      LOVEKEEP_ADAPTERS: "postgres",
      APPLE_AUDIENCES: "app.lovekeep",
      AZURE_COMMUNICATION_CONNECTION_STRING: "endpoint=https://lovekeep.example.com/;accesskey=bWFkZS11cA==",
      LOVEKEEP_INVITE_SENDER_ADDRESS: "invites@lovekeep.example.com",
      LOVEKEEP_HASHING_KEY: "a-hashing-key-for-tests-only-0123",
      AZURE_STORAGE_CONNECTION_STRING:
        "DefaultEndpointsProtocol=https;AccountName=lovekeeptests;AccountKey=bWFkZS11cA==;EndpointSuffix=core.windows.net",
    });

    expect(exitCode).toBe(1);
    expect(output).toContain("The database is missing migrations this server needs");
    expect(output).not.toContain(PASSWORD);
  });
});
