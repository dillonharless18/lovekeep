import { describe, expect, it } from "vitest";
import {
  assertFunctionsEnvironment,
  readProcessingReclaimFunctionConfig,
  readStoredAudioFunctionConfig,
  originOnPort,
  readConfig,
  readMigrateConfig,
  readRemindersFunctionConfig,
} from "./config";

const connectionString = "endpoint=https://lovekeep-dev.communication.azure.com/;accesskey=c2VjcmV0LWtleQ==";
const lovekeepSender = "meetings@lovekeep.app";
const hashingKey = "0123456789abcdef0123456789abcdef";
const storageConnectionString =
  "DefaultEndpointsProtocol=https;AccountName=lovekeepdev;AccountKey=c3RvcmFnZS1rZXk=;EndpointSuffix=core.windows.net";
const azureTestSender = "DoNotReply@0f1e2d3c-4b5a-4968-8776-655443322110.azurecomm.net";

const postgres = {
  LOVEKEEP_ADAPTERS: "postgres",
  DATABASE_URL: "postgres://localhost/lovekeep",
  APPLE_AUDIENCES: "app.lovekeep",
  AZURE_COMMUNICATION_CONNECTION_STRING: connectionString,
  LOVEKEEP_INVITE_SENDER_ADDRESS: lovekeepSender,
  LOVEKEEP_HASHING_KEY: hashingKey,
  AZURE_STORAGE_CONNECTION_STRING: storageConnectionString,
};

const GOOGLE_IOS_CLIENT = "123456789012-a1b2c3d4e5f6.apps.googleusercontent.com";
const SECOND_GOOGLE_IOS_CLIENT = "123456789012-f6e5d4c3b2a1.apps.googleusercontent.com";

const machineAt = (address: string | undefined) => ({
  networkAddress: () => address,
  readTextFile: () => {
    throw new Error("this test reads no file");
  },
});

const fakesConfig = (env: Readonly<Record<string, string>>) => {
  const config = readConfig({ LOVEKEEP_ADAPTERS: "fakes", ...env });
  if (config.adapters !== "fakes") throw new Error("the fakes weren't chosen");
  return config;
};

describe("readConfig", () => {
  it("requires the adapters to be chosen explicitly", () => {
    expect(() => readConfig({})).toThrow(/LOVEKEEP_ADAPTERS/);
  });

  it("keeps the all-fakes API on this computer by default, taking audio uploads there too", () => {
    expect(readConfig({ LOVEKEEP_ADAPTERS: "fakes" })).toEqual({
      adapters: "fakes",
      host: "127.0.0.1",
      port: 3000,
      callerAddressSource: { kind: "socket" },
      audioUploadOrigin: "http://127.0.0.1:3000",
    });
  });

  it("opens the all-fakes API to the local network only when asked, for a phone, taking uploads at this computer's address", () => {
    expect(
      readConfig({ LOVEKEEP_ADAPTERS: "fakes", LOVEKEEP_LISTEN_ON_NETWORK: "1", PORT: "3001" }, machineAt("192.168.1.20")),
    ).toMatchObject({ host: "0.0.0.0", audioUploadOrigin: "http://192.168.1.20:3001" });
  });

  it("takes the all-fakes API's audio uploads at the origin it's told", () => {
    expect(
      readConfig({ LOVEKEEP_ADAPTERS: "fakes", LOVEKEEP_FAKE_AUDIO_UPLOAD_ORIGIN: "http://lovekeep-dev.local:3000" }),
    ).toMatchObject({ audioUploadOrigin: "http://lovekeep-dev.local:3000" });
  });

  it.each(["lovekeep-dev.local", "ftp://lovekeep-dev.local", "http://lovekeep-dev.local:3000/uploads"])(
    "refuses an audio upload origin of %s",
    (origin) => {
      expect(() => readConfig({ LOVEKEEP_ADAPTERS: "fakes", LOVEKEEP_FAKE_AUDIO_UPLOAD_ORIGIN: origin })).toThrow(
        /LOVEKEEP_FAKE_AUDIO_UPLOAD_ORIGIN/,
      );
    },
  );

  it("asks for the audio upload origin when this computer has no network address to offer a phone", () => {
    expect(() =>
      readConfig({ LOVEKEEP_ADAPTERS: "fakes", LOVEKEEP_LISTEN_ON_NETWORK: "1" }, machineAt(undefined)),
    ).toThrow(/LOVEKEEP_FAKE_AUDIO_UPLOAD_ORIGIN/);
  });

  it.each(["abc", "", "00", "70000", "8080.5"])("refuses a PORT of '%s'", (port) => {
    expect(() => readConfig({ LOVEKEEP_ADAPTERS: "fakes", PORT: port })).toThrow(/PORT/);
  });

  it("lets the all-fakes API listen on whichever port is free, and nothing else", () => {
    expect(readConfig({ LOVEKEEP_ADAPTERS: "fakes", PORT: "0" })).toMatchObject({ port: 0 });
    expect(() => readConfig({ ...postgres, PORT: "0" })).toThrow(/PORT/);
  });

  it("takes audio uploads at the port the all-fakes API was given, unless told another", () => {
    const { audioUploadOrigin } = fakesConfig({ PORT: "0" });

    expect(originOnPort(audioUploadOrigin, 51234)).toBe("http://127.0.0.1:51234");
    expect(originOnPort("http://lovekeep-dev.local:3000", 51234)).toBe("http://lovekeep-dev.local:3000");
  });

  it("trusts the proxies it's given by address", () => {
    expect(
      readConfig({ ...postgres, LOVEKEEP_TRUSTED_PROXIES: "10.0.0.0/8, 192.168.1.5" }),
    ).toMatchObject({ callerAddressSource: { kind: "trusted-proxies", proxies: ["10.0.0.0/8", "192.168.1.5"] } });
  });

  it("takes a caller's address from the socket unless told another source", () => {
    expect(readConfig(postgres)).toMatchObject({ callerAddressSource: { kind: "socket" } });
  });

  it.each(["true", "1", "everything", "10.0.0.0/99"])(
    "refuses a trusted proxy of %s, which isn't an address or range",
    (value) => {
      expect(() => readConfig({ ...postgres, LOVEKEEP_TRUSTED_PROXIES: value })).toThrow(
        /LOVEKEEP_TRUSTED_PROXIES/,
      );
    },
  );

  it.each([
    { adapters: "Postgres", env: postgres },
    { adapters: "all-fakes", env: { LOVEKEEP_ADAPTERS: "fakes" } },
  ])("reads the header that names a caller's address, given in any case, for the $adapters API", ({ env }) => {
    expect(readConfig({ ...env, LOVEKEEP_CALLER_ADDRESS_HEADER: "LOVEKEEP-CALLER-ADDRESS" })).toMatchObject({
      callerAddressSource: { kind: "header", name: "lovekeep-caller-address" },
    });
  });

  it.each(["X-Forwarded-For", "Authorization", "lovekeep-caller-adress", "lovekeep-caller-address ", ""])(
    "refuses to read a caller's address from a header named %j, which the front door doesn't overwrite",
    (value) => {
      expect(() => readConfig({ ...postgres, LOVEKEEP_CALLER_ADDRESS_HEADER: value })).toThrow(
        /^LOVEKEEP_CALLER_ADDRESS_HEADER must be lovekeep-caller-address/,
      );
    },
  );

  it("refuses two sources of a caller's address", () => {
    const both = { LOVEKEEP_CALLER_ADDRESS_HEADER: "lovekeep-caller-address", LOVEKEEP_TRUSTED_PROXIES: "10.0.0.0/8" };

    expect(() => readConfig({ ...postgres, ...both })).toThrow(
      "LOVEKEEP_CALLER_ADDRESS_HEADER and LOVEKEEP_TRUSTED_PROXIES can't both be set: a caller's address has one source",
    );
  });

  describe("in production", () => {
    const inProduction = { ...postgres, NODE_ENV: "production", EXPO_ACCESS_TOKEN: "expo-access-token" };

    it("refuses to start with no source of a caller's address but the socket, which callers behind a front door share", () => {
      expect(() => readConfig(inProduction)).toThrow(
        "LOVEKEEP_CALLER_ADDRESS_HEADER or LOVEKEEP_TRUSTED_PROXIES is required in production: behind a front door, every caller would otherwise share one request limit",
      );
    });

    it.each([
      { setting: "LOVEKEEP_CALLER_ADDRESS_HEADER", value: "lovekeep-caller-address", kind: "header" },
      { setting: "LOVEKEEP_TRUSTED_PROXIES", value: "10.0.0.0/8", kind: "trusted-proxies" },
    ])("starts with $setting alone", ({ setting, value, kind }) => {
      expect(readConfig({ ...inProduction, [setting]: value })).toMatchObject({ callerAddressSource: { kind } });
    });
  });

  it("refuses the all-fakes API in production", () => {
    expect(() => readConfig({ LOVEKEEP_ADAPTERS: "fakes", NODE_ENV: "production" })).toThrow(
      /production/,
    );
  });

  it("reads the Postgres configuration", () => {
    expect(readConfig({ ...postgres, PORT: "8080" })).toEqual({
      adapters: "postgres",
      host: "0.0.0.0",
      port: 8080,
      callerAddressSource: { kind: "socket" },
      database: { kind: "url", url: "postgres://localhost/lovekeep" },
      appleAudiences: ["app.lovekeep"],
      googleAudiences: [],
      calendarInvites: { connectionString, senderAddress: lovekeepSender },
      hashingKey,
      audioStorage: { connectionString: storageConnectionString, containerPrefix: "meeting-audio" },
      workQueue: { connectionString: storageConnectionString, queueName: "work" },
    });
  });

  it("passes Expo an access token when one is set", () => {
    const config = readConfig({ ...postgres, EXPO_ACCESS_TOKEN: "expo-access-token" });

    expect(config.adapters === "postgres" && config.expoAccessToken).toBe("expo-access-token");
  });

  it("requires an Expo access token in production, and only there", () => {
    expect(() => readConfig({ ...postgres, NODE_ENV: "production" })).toThrow("EXPO_ACCESS_TOKEN is required in production");
    expect(readConfig(postgres)).not.toHaveProperty("expoAccessToken");
  });

  it("accepts Google tokens for the OAuth client IDs it's given", () => {
    expect(
      readConfig({
        ...postgres,
        GOOGLE_AUDIENCES: `${GOOGLE_IOS_CLIENT}, ${SECOND_GOOGLE_IOS_CLIENT}`,
      }),
    ).toMatchObject({ googleAudiences: [GOOGLE_IOS_CLIENT, SECOND_GOOGLE_IOS_CLIENT] });
  });

  it.each(["development", "production"])(
    "leaves Google sign-in off in %s until a Google client is configured",
    (nodeEnv) => {
      expect(
        readConfig({
          ...postgres,
          NODE_ENV: nodeEnv,
          EXPO_ACCESS_TOKEN: "expo-access-token",
          LOVEKEEP_CALLER_ADDRESS_HEADER: "lovekeep-caller-address",
        }),
      ).toMatchObject({ googleAudiences: [] });
    },
  );

  it.each(["app.lovekeep", "host.exp.Exponent", "*", "lovekeep.apps.googleusercontent.com", ","])(
    "refuses a Google audience of %s, which isn't a Google OAuth client ID",
    (value) => {
      expect(() => readConfig({ ...postgres, GOOGLE_AUDIENCES: value })).toThrow(
        /GOOGLE_AUDIENCES/,
      );
    },
  );

  it.each(["DATABASE_URL", "APPLE_AUDIENCES", "AZURE_COMMUNICATION_CONNECTION_STRING", "LOVEKEEP_INVITE_SENDER_ADDRESS", "LOVEKEEP_HASHING_KEY", "AZURE_STORAGE_CONNECTION_STRING"])(
    "requires %s for Postgres",
    (name) => {
      expect(() => readConfig({ ...postgres, [name]: "" })).toThrow(name);
    },
  );

  it("says the hashing key is required when it isn't set", () => {
    expect(() => readConfig({ ...postgres, LOVEKEEP_HASHING_KEY: undefined })).toThrow("LOVEKEEP_HASHING_KEY is required");
  });

  it("refuses a hashing key shorter than 32 bytes, without repeating it", () => {
    const read = () => readConfig({ ...postgres, LOVEKEEP_HASHING_KEY: "0123456789abcdef0123456789abcde" });

    expect(read).toThrow(/LOVEKEEP_HASHING_KEY must be at least 32 bytes/);
    expect(read).not.toThrow(/0123456789abcdef/);
  });

  describe("audio storage", () => {
    const azurite =
      "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=c3RvcmFnZS1rZXk=;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;";

    it.each([
      ["no account key", "DefaultEndpointsProtocol=https;AccountName=lovekeepdev;EndpointSuffix=core.windows.net"],
      ["no account name", "DefaultEndpointsProtocol=https;AccountKey=c3RvcmFnZS1rZXk=;EndpointSuffix=core.windows.net"],
    ])("refuses a connection string with %s, without repeating the secret", (_, value) => {
      const read = () => readConfig({ ...postgres, AZURE_STORAGE_CONNECTION_STRING: value });

      expect(read).toThrow(/AZURE_STORAGE_CONNECTION_STRING/);
      expect(read).not.toThrow(/c3RvcmFnZS1rZXk/);
    });

    it.each([
      [
        "a repeated protocol, http first",
        "DefaultEndpointsProtocol=http;DefaultEndpointsProtocol=https;AccountName=lovekeepdev;AccountKey=c3RvcmFnZS1rZXk=;EndpointSuffix=core.windows.net",
      ],
      [
        "a doubled blob endpoint, http first",
        "DefaultEndpointsProtocol=https;AccountName=lovekeepdev;AccountKey=c3RvcmFnZS1rZXk=;BlobEndpoint=http://lovekeepdev.blob.core.windows.net;BlobEndpoint=https://lovekeepdev.blob.core.windows.net",
      ],
      ["the development storage shortcut", "UseDevelopmentStorage=true;AccountName=lovekeepdev;AccountKey=c3RvcmFnZS1rZXk="],
      [
        "a blob endpoint but no protocol",
        "BlobEndpoint=https://lovekeepdev.blob.core.windows.net;AccountName=lovekeepdev;AccountKey=c3RvcmFnZS1rZXk=",
      ],
    ])("refuses %s unless told it's the emulator, without repeating the secret", (_, value) => {
      const read = () => readConfig({ ...postgres, AZURE_STORAGE_CONNECTION_STRING: value });

      expect(read).toThrow(/AZURE_STORAGE_CONNECTION_STRING/);
      expect(read).not.toThrow(/c3RvcmFnZS1rZXk/);
    });

    it("accepts Azurite's http endpoint only when told it's the emulator", () => {
      expect(
        readConfig({ ...postgres, AZURE_STORAGE_CONNECTION_STRING: azurite, LOVEKEEP_STORAGE_EMULATOR: "1" }),
      ).toMatchObject({
        audioStorage: { connectionString: azurite, emulator: true },
        workQueue: { connectionString: azurite, emulator: true },
      });
      expect(readConfig(postgres)).not.toHaveProperty("audioStorage.emulator");
      expect(readConfig(postgres)).not.toHaveProperty("workQueue.emulator");
    });

    it("refuses an endpoint without TLS unless told it's the emulator, without repeating the secret", () => {
      const read = () => readConfig({ ...postgres, AZURE_STORAGE_CONNECTION_STRING: azurite });

      expect(read).toThrow(/AZURE_STORAGE_CONNECTION_STRING/);
      expect(read).not.toThrow(/c3RvcmFnZS1rZXk/);
    });

    it("refuses the emulator in production", () => {
      expect(() =>
        readConfig({
          ...postgres,
          NODE_ENV: "production",
          EXPO_ACCESS_TOKEN: "expo",
          AZURE_STORAGE_CONNECTION_STRING: azurite,
          LOVEKEEP_STORAGE_EMULATOR: "1",
        }),
      ).toThrow("LOVEKEEP_STORAGE_EMULATOR");
    });
  });

  describe("calendar invites", () => {
    it.each([
      ["no access key", "endpoint=https://lovekeep-dev.communication.azure.com/"],
      ["no endpoint", "accesskey=c2VjcmV0LWtleQ=="],
      ["an endpoint without TLS", "endpoint=http://lovekeep-dev.communication.azure.com/;accesskey=c2VjcmV0LWtleQ=="],
      ["an endpoint that isn't a URL", "endpoint=lovekeep-dev;accesskey=c2VjcmV0LWtleQ=="],
    ])("refuses a connection string with %s, without repeating the secret", (_, value) => {
      const read = () => readConfig({ ...postgres, AZURE_COMMUNICATION_CONNECTION_STRING: value });

      expect(read).toThrow(/AZURE_COMMUNICATION_CONNECTION_STRING/);
      expect(read).not.toThrow(/c2VjcmV0LWtleQ/);
    });

    it("accepts the key names in any case, as the portal and docs spell them differently", () => {
      const portal = "endpoint=https://lovekeep-dev.communication.azure.com/;accessKey=c2VjcmV0LWtleQ==";

      expect(readConfig({ ...postgres, AZURE_COMMUNICATION_CONNECTION_STRING: portal })).toMatchObject({
        calendarInvites: { connectionString: portal },
      });
    });

    it("refuses a sender that isn't an email address", () => {
      expect(() => readConfig({ ...postgres, LOVEKEEP_INVITE_SENDER_ADDRESS: "DoNotReply" })).toThrow(
        /LOVEKEEP_INVITE_SENDER_ADDRESS/,
      );
    });

    it("refuses Azure's managed test domain in production", () => {
      expect(() =>
        readConfig({ ...postgres, NODE_ENV: "production", LOVEKEEP_INVITE_SENDER_ADDRESS: azureTestSender }),
      ).toThrow(/azurecomm\.net/);
      expect(readConfig({ ...postgres, LOVEKEEP_INVITE_SENDER_ADDRESS: azureTestSender })).toMatchObject({
        calendarInvites: { senderAddress: azureTestSender },
      });
      expect(
        readConfig({
          ...postgres,
          NODE_ENV: "production",
          LOVEKEEP_INVITE_SENDER_ADDRESS: "meetings@lovekeep.app",
          EXPO_ACCESS_TOKEN: "expo-access-token",
          LOVEKEEP_CALLER_ADDRESS_HEADER: "lovekeep-caller-address",
        }),
      ).toMatchObject({ calendarInvites: { senderAddress: "meetings@lovekeep.app" } });
    });
  });

  it("refuses Expo Go's shared audience unless the dev flag allows it", () => {
    const withExpoGo = { ...postgres, APPLE_AUDIENCES: "app.lovekeep,host.exp.Exponent" };

    expect(() => readConfig(withExpoGo)).toThrow(/host\.exp\.Exponent/);
    expect(readConfig({ ...withExpoGo, LOVEKEEP_ALLOW_EXPO_GO: "1" })).toMatchObject({
      appleAudiences: ["app.lovekeep", "host.exp.Exponent"],
    });
  });

  it("refuses Expo Go's shared audience in production even with the dev flag", () => {
    expect(() =>
      readConfig({
        ...postgres,
        APPLE_AUDIENCES: "host.exp.Exponent",
        LOVEKEEP_ALLOW_EXPO_GO: "1",
        NODE_ENV: "production",
      }),
    ).toThrow(/host\.exp\.Exponent/);
  });
});

describe("the database", () => {
  const url = "postgres://localhost/lovekeep";
  const password = "p@:/?#%word";
  const caFile = "/etc/lovekeep/rds-ca.pem";
  const caCertificates = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";
  const parts = {
    LOVEKEEP_DATABASE_HOST: "lovekeep.example.com",
    LOVEKEEP_DATABASE_PORT: "5432",
    LOVEKEEP_DATABASE_NAME: "lovekeep",
    LOVEKEEP_DATABASE_USER: "lovekeep_app",
    LOVEKEEP_DATABASE_PASSWORD: password,
    LOVEKEEP_DATABASE_CA_FILE: caFile,
  };
  const verifiedTls = {
    kind: "verified-tls",
    host: "lovekeep.example.com",
    port: 5432,
    name: "lovekeep",
    user: "lovekeep_app",
    password,
    caCertificates,
  };

  const machineHolding = (files: Readonly<Record<string, string>>) => ({
    ...machineAt(undefined),
    readTextFile: (path: string) => {
      const text = files[path];
      if (text === undefined) throw Object.assign(new Error(`no such file, open '${path}'`), { code: "ENOENT" });
      return text;
    },
  });
  const machine = machineHolding({ [caFile]: caCertificates });

  const refusalOf = (read: () => unknown) => {
    try {
      read();
    } catch (error) {
      return String(error);
    }
    throw new Error("the settings were accepted");
  };

  const { DATABASE_URL: _, ...everythingElse } = postgres;
  const api = (env: Readonly<Record<string, string>>, on = machine) => readConfig({ ...everythingElse, ...env }, on);
  const apiInProduction = (env: Readonly<Record<string, string>>, on = machine) =>
    api({ NODE_ENV: "production", EXPO_ACCESS_TOKEN: "expo-access-token", LOVEKEEP_CALLER_ADDRESS_HEADER: "lovekeep-caller-address", ...env }, on);

  describe.each([
    { reader: "the API", read: api },
    { reader: "the API in production", read: apiInProduction },
    { reader: "migrate", read: (env: Readonly<Record<string, string>>, on = machine) => readMigrateConfig(env, on) },
  ])("read by $reader", ({ read }) => {
    it("is named by DATABASE_URL alone", () => {
      expect(read({ DATABASE_URL: url })).toMatchObject({ database: { kind: "url", url } });
    });

    it("is named by its parts alone, trusting the certificates in the CA file", () => {
      expect(read(parts)).toMatchObject({ database: verifiedTls });
    });

    it.each(Object.entries(parts))("refuses %s beside DATABASE_URL", (name, value) => {
      const refusal = refusalOf(() => read({ DATABASE_URL: url, [name]: value }));

      expect(refusal).toContain(`DATABASE_URL and ${name} can't both be set`);
      expect(refusal).not.toContain(password);
    });

    it.each(Object.keys(parts))("refuses parts without %s, naming only what is missing", (missing) => {
      const refusal = refusalOf(() => read({ ...parts, [missing]: "" }));

      expect(refusal).toBe(`Error: ${missing} is required when the database is named by its parts`);
    });

    it("names every missing part at once", () => {
      expect(refusalOf(() => read({ LOVEKEEP_DATABASE_PASSWORD: password, LOVEKEEP_DATABASE_USER: "lovekeep_app" }))).toBe(
        "Error: LOVEKEEP_DATABASE_HOST, LOVEKEEP_DATABASE_PORT, LOVEKEEP_DATABASE_NAME, LOVEKEEP_DATABASE_CA_FILE are required when the database is named by its parts",
      );
    });

    it("requires one of the two", () => {
      expect(refusalOf(() => read({}))).toMatch(/DATABASE_URL is required, or .*LOVEKEEP_DATABASE_HOST/);
    });

    it.each([
      { name: "LOVEKEEP_DATABASE_PORT", value: "not-a-port" },
      { name: "LOVEKEEP_DATABASE_HOST", value: "/var/run/postgresql" },
      { name: "LOVEKEEP_DATABASE_HOST", value: "lovekeep.example.com:5432" },
      { name: "LOVEKEEP_DATABASE_HOST", value: `postgres://lovekeep_app:${password}@lovekeep.example.com` },
    ])("refuses $value as $name, without showing the password", ({ name, value }) => {
      const refusal = refusalOf(() => read({ ...parts, [name]: value }));

      expect(refusal).toContain(`${name} is invalid`);
      expect(refusal).not.toContain(password);
    });

    it("refuses a CA file it can't read, naming the setting and the path", () => {
      expect(refusalOf(() => read(parts, machineHolding({})))).toBe(
        `Error: LOVEKEEP_DATABASE_CA_FILE can't be read: ${caFile} (Error ENOENT)`,
      );
    });

    it.each(["", "\n", "something private"])("refuses a CA file that holds %j, no certificate, without showing it", (contents) => {
      expect(refusalOf(() => read(parts, machineHolding({ [caFile]: contents })))).toBe(
        `Error: LOVEKEEP_DATABASE_CA_FILE holds no PEM certificate: ${caFile}`,
      );
    });
  });
});

describe("the Functions' configuration", () => {
  const reminders = {
    DATABASE_URL: "postgres://localhost/lovekeep",
    AZURE_COMMUNICATION_CONNECTION_STRING: connectionString,
    LOVEKEEP_INVITE_SENDER_ADDRESS: lovekeepSender,
    LOVEKEEP_HASHING_KEY: hashingKey,
  };

  it("refuses to start in Azure unless NODE_ENV says production", () => {
    expect(() => assertFunctionsEnvironment({ WEBSITE_SITE_NAME: "lovekeep-functions" })).toThrow("NODE_ENV=production");
    expect(() => assertFunctionsEnvironment({ WEBSITE_SITE_NAME: "lovekeep-functions", NODE_ENV: "production" })).not.toThrow();
    expect(() => assertFunctionsEnvironment({})).not.toThrow();
  });

  it("reads only what the reminders Function needs, with no audiences, storage account or invite settings", () => {
    expect(readRemindersFunctionConfig(reminders)).toEqual({ databaseUrl: "postgres://localhost/lovekeep" });
  });

  it("reads the reminders Function's configuration without any invite setting, since it sends no invites", () => {
    const inAzure = {
      DATABASE_URL: "postgres://localhost/lovekeep",
      WEBSITE_SITE_NAME: "lovekeep-functions",
      NODE_ENV: "production",
      EXPO_ACCESS_TOKEN: "expo-access-token",
    };

    expect(readRemindersFunctionConfig(inAzure)).toEqual({
      databaseUrl: "postgres://localhost/lovekeep",
      expoAccessToken: "expo-access-token",
    });
  });

  it("requires an Expo access token for the reminders Function in production", () => {
    const inAzure = { ...reminders, WEBSITE_SITE_NAME: "lovekeep-functions", NODE_ENV: "production" };

    expect(() => readRemindersFunctionConfig(inAzure)).toThrow("EXPO_ACCESS_TOKEN");
    expect(readRemindersFunctionConfig({ ...inAzure, EXPO_ACCESS_TOKEN: "expo-access-token" })).toMatchObject({
      expoAccessToken: "expo-access-token",
    });
  });
});

describe("the audio-sweep and work Functions' configuration", () => {
  it("reads the database and the storage account, refusing the emulator in production", () => {
    const env = { DATABASE_URL: "postgres://localhost/lovekeep", AZURE_STORAGE_CONNECTION_STRING: storageConnectionString };

    expect(readStoredAudioFunctionConfig(env)).toEqual({
      databaseUrl: "postgres://localhost/lovekeep",
      audioStorage: { connectionString: storageConnectionString, containerPrefix: "meeting-audio" },
    });
    expect(() => readStoredAudioFunctionConfig({ ...env, NODE_ENV: "production", LOVEKEEP_STORAGE_EMULATOR: "1" })).toThrow("LOVEKEEP_STORAGE_EMULATOR");
  });
});

describe("the processing-reclaim Function's configuration", () => {
  it("reads the database and the work queue's account, refusing the emulator in production", () => {
    const env = { DATABASE_URL: "postgres://localhost/lovekeep", AZURE_STORAGE_CONNECTION_STRING: storageConnectionString };

    expect(readProcessingReclaimFunctionConfig(env)).toEqual({
      databaseUrl: "postgres://localhost/lovekeep",
      workQueue: { connectionString: storageConnectionString, queueName: "work" },
    });
    expect(() => readProcessingReclaimFunctionConfig({ ...env, NODE_ENV: "production", LOVEKEEP_STORAGE_EMULATOR: "1" })).toThrow("LOVEKEEP_STORAGE_EMULATOR");
  });
});
