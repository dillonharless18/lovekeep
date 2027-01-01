import { X509Certificate } from "node:crypto";
import { z } from "zod";
import type { BlobAudioStoreConfig } from "../audio/blob-audio-store";
import type { StorageAccountConfig } from "../azure-storage/https-client";
import { errorNameAndCodeOf } from "../logging/error-name";
import type { DatabaseConnection } from "../postgres/database";
import type { CallerAddressSource } from "../request-limits/core";
import { LONGEST_DRAIN_SECONDS } from "../shutdown/core";
import type { RemindersOnPostgresConfig } from "./postgres-reminders";
import { WORK_QUEUE_NAME, type StorageQueueWorkQueueConfig } from "../work-queue/storage-queue-work-queue";

export type Config = {
  readonly host: string;
  readonly shutdownDrainSeconds: number;
  readonly port: number;
  readonly callerAddressSource: CallerAddressSource;
} & (
  | { readonly adapters: "fakes"; readonly audioUploadOrigin: string }
  | {
      readonly adapters: "postgres";
      readonly database: DatabaseConnection;
      readonly appleAudiences: readonly string[];
      readonly googleAudiences: readonly string[];
      readonly calendarInvites: CalendarInvitesConfig;
      readonly hashingKey: string;
      readonly audioStorage: BlobAudioStoreConfig;
      readonly workQueue: StorageQueueWorkQueueConfig;
      readonly expoAccessToken?: string;
    }
);

export type CalendarInvitesConfig = {
  readonly connectionString: string;
  readonly senderAddress: string;
};

const EXPO_GO_AUDIENCE = "host.exp.Exponent";

const GoogleClientId = z.string().regex(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);

const Port = z.coerce.number().int().min(1).max(65535);
const PortOrWhicheverIsFree = z.union([z.literal("0").transform(Number), Port]);
const SenderAddress = z.email();

const AZURE_MANAGED_TEST_DOMAIN = /\.azurecomm\.net$/i;
const ProxyAddress = z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]);

type Env = Readonly<Record<string, string | undefined>>;

const parse = <T>(env: Env, name: string, schema: z.ZodType<T>, refusal: "shows-value" | "hides-value" = "shows-value"): T => {
  const parsed = schema.safeParse(env[name]);
  if (parsed.success) return parsed.data;
  if (refusal === "hides-value") throw new Error(`${name} is invalid (the value isn't shown: it may hold a secret)`);
  throw new Error(`${name} is invalid: ${env[name]}`);
};

const trustedProxiesFrom = (list: string) => {
  const addresses = list.split(",").map((address) => address.trim());
  if (!addresses.every((address) => ProxyAddress.safeParse(address).success)) {
    throw new Error(`LOVEKEEP_TRUSTED_PROXIES must list IP addresses or CIDR ranges: ${list}`);
  }
  return addresses;
};

const googleAudiencesFrom = (list: string | undefined) => {
  if (list === undefined) return [];
  const audiences = list.split(",").map((audience) => audience.trim());
  if (!audiences.every((audience) => GoogleClientId.safeParse(audience).success)) {
    throw new Error(`GOOGLE_AUDIENCES must list Google OAuth client IDs: ${list}`);
  }
  return audiences;
};

const required = (env: Env, name: string) => {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

export type Machine = {
  readonly networkAddress: () => string | undefined;
  readonly readTextFile: (path: string) => string;
};

const DATABASE_CA_FILE = "LOVEKEEP_DATABASE_CA_FILE";

const DATABASE_PARTS = [
  "LOVEKEEP_DATABASE_HOST",
  "LOVEKEEP_DATABASE_PORT",
  "LOVEKEEP_DATABASE_NAME",
  "LOVEKEEP_DATABASE_USER",
  "LOVEKEEP_DATABASE_PASSWORD",
  DATABASE_CA_FILE,
] as const;

const DatabaseHost = z.union([z.hostname(), z.ipv4(), z.ipv6()]);

const textOfCaFile = (path: string, machine: Machine) => {
  try {
    return machine.readTextFile(path);
  } catch (error) {
    throw new Error(`${DATABASE_CA_FILE} names a file that can't be read (${errorNameAndCodeOf(error)})`);
  }
};

const PEM_CERTIFICATE = /-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g;
const PEM_MARKER = "-----";

const certificatesIfAllAreWhole = (text: string): readonly string[] => {
  if (text.replace(PEM_CERTIFICATE, "").includes(PEM_MARKER)) return [];
  try {
    return (text.match(PEM_CERTIFICATE) ?? []).map((pem) => new X509Certificate(pem).toString());
  } catch {
    return [];
  }
};

const caCertificatesFrom = (path: string, machine: Machine) => {
  const certificates = certificatesIfAllAreWhole(textOfCaFile(path, machine));
  // Given an empty `ca`, Node trusts its built-in public authorities instead.
  if (certificates.length === 0) throw new Error(`${DATABASE_CA_FILE} names a file that isn't a list of whole PEM certificates`);
  // Node reads a PEM list by stricter rules and silently drops what it can't read, so it gets the certificates parsed here, not the file.
  return certificates.join("");
};

const databaseByUrl = (url: string, presentParts: readonly string[], production: boolean): DatabaseConnection => {
  if (presentParts.length > 0) throw new Error(`DATABASE_URL and ${presentParts.join(", ")} can't both be set: the database is named once`);
  if (production) {
    throw new Error(`DATABASE_URL can't be used in production: name the database by its parts, ${DATABASE_PARTS.join(", ")}`);
  }
  return { kind: "url", url };
};

const databaseByParts = (env: Env, machine: Machine, presentParts: readonly string[], production: boolean): DatabaseConnection => {
  if (presentParts.length === 0 && !production) throw new Error(`DATABASE_URL is required, or all of ${DATABASE_PARTS.join(", ")}`);
  const missing = DATABASE_PARTS.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} required when the database is named by its parts`);
  }
  return {
    kind: "verified-tls",
    host: parse(env, "LOVEKEEP_DATABASE_HOST", DatabaseHost, "hides-value"),
    port: parse(env, "LOVEKEEP_DATABASE_PORT", Port, "hides-value"),
    name: required(env, "LOVEKEEP_DATABASE_NAME"),
    user: required(env, "LOVEKEEP_DATABASE_USER"),
    password: required(env, "LOVEKEEP_DATABASE_PASSWORD"),
    caCertificates: caCertificatesFrom(required(env, DATABASE_CA_FILE), machine),
  };
};

const databaseFrom = (env: Env, machine: Machine): DatabaseConnection => {
  const production = env.NODE_ENV === "production";
  const presentParts = DATABASE_PARTS.filter((name) => env[name]);
  return env.DATABASE_URL
    ? databaseByUrl(env.DATABASE_URL, presentParts, production)
    : databaseByParts(env, machine, presentParts, production);
};

const connectionStringParts = (value: string): ReadonlyMap<string, string> =>
  new Map(
    value.split(";").flatMap((part) => {
      const at = part.indexOf("=");
      return at > 0 ? [[part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim()] as const] : [];
    }),
  );

const connectionStringFrom = (env: Env) => {
  const name = "AZURE_COMMUNICATION_CONNECTION_STRING";
  const value = required(env, name);
  const parts = connectionStringParts(value);
  const endpoint = parts.get("endpoint");
  const isHttps = endpoint !== undefined && URL.canParse(endpoint) && new URL(endpoint).protocol === "https:";
  if (!isHttps || !parts.get("accesskey")) {
    throw new Error(`${name} must be "endpoint=https://...;accesskey=..." (the value isn't shown: it holds a secret)`);
  }
  return value;
};

const AUDIO_CONTAINER_PREFIX = "meeting-audio";

const keyNamesOf = (connectionString: string) =>
  connectionString
    .split(";")
    .flatMap((part) => (part.includes("=") ? [part.slice(0, part.indexOf("=")).trim().toLowerCase()] : []));

const namesProtocolAccountAndKeyOnce = (connectionString: string, parts: ReadonlyMap<string, string>) => {
  const keys = keyNamesOf(connectionString);
  return (
    new Set(keys).size === keys.length &&
    parts.has("defaultendpointsprotocol") &&
    !!parts.get("accountname") &&
    !!parts.get("accountkey")
  );
};

const servesOverHttp = (parts: ReadonlyMap<string, string>) => {
  const blobEndpoint = parts.get("blobendpoint");
  return (
    parts.has("usedevelopmentstorage") ||
    parts.get("defaultendpointsprotocol")?.toLowerCase() !== "https" ||
    (blobEndpoint !== undefined && !blobEndpoint.toLowerCase().startsWith("https:"))
  );
};

export const STORAGE_CONNECTION_SETTING = "AZURE_STORAGE_CONNECTION_STRING";

const storageAccountFrom = (env: Env, production: boolean): StorageAccountConfig => {
  const connectionString = required(env, STORAGE_CONNECTION_SETTING);
  const emulator = env.LOVEKEEP_STORAGE_EMULATOR === "1";
  if (emulator && production) throw new Error("LOVEKEEP_STORAGE_EMULATOR can't be set in production");
  const parts = connectionStringParts(connectionString);
  if (!namesProtocolAccountAndKeyOnce(connectionString, parts) || (servesOverHttp(parts) && !emulator)) {
    throw new Error(
      `${STORAGE_CONNECTION_SETTING} must name DefaultEndpointsProtocol, the account and its key, each once, over https unless LOVEKEEP_STORAGE_EMULATOR=1 (the value isn't shown: it holds a secret)`,
    );
  }
  return { connectionString, ...(emulator ? { emulator: true } : {}) };
};

const audioStorageFrom = (env: Env, production: boolean): BlobAudioStoreConfig => ({
  ...storageAccountFrom(env, production),
  containerPrefix: AUDIO_CONTAINER_PREFIX,
});

const workQueueFrom = (env: Env, production: boolean): StorageQueueWorkQueueConfig => ({
  ...storageAccountFrom(env, production),
  queueName: WORK_QUEUE_NAME,
});

const MIN_HASHING_KEY_BYTES = 32;

const hashingKeyFrom = (env: Env) => {
  const name = "LOVEKEEP_HASHING_KEY";
  const key = required(env, name);
  if (Buffer.byteLength(key, "utf8") < MIN_HASHING_KEY_BYTES) {
    throw new Error(`${name} must be at least ${MIN_HASHING_KEY_BYTES} bytes (the value isn't shown: it's a secret)`);
  }
  return key;
};

const calendarInvitesFrom = (env: Env, production: boolean): CalendarInvitesConfig => {
  const connectionString = connectionStringFrom(env);
  const senderAddress = parse(env, "LOVEKEEP_INVITE_SENDER_ADDRESS", SenderAddress);
  if (production && AZURE_MANAGED_TEST_DOMAIN.test(senderAddress)) {
    throw new Error(
      "LOVEKEEP_INVITE_SENDER_ADDRESS is on Azure's managed test domain (azurecomm.net); production sends from a verified Lovekeep domain",
    );
  }
  return { connectionString, senderAddress };
};

const UploadOrigin = z.url({ protocol: /^https?$/ }).refine((url) => URL.parse(url)?.origin === url);

const fakeAudioUploadOriginFrom = (
  env: Env,
  host: string,
  port: number,
  networkAddress: () => string | undefined,
): string => {
  if (env.LOVEKEEP_FAKE_AUDIO_UPLOAD_ORIGIN !== undefined) return parse(env, "LOVEKEEP_FAKE_AUDIO_UPLOAD_ORIGIN", UploadOrigin);
  const address = host === "0.0.0.0" ? networkAddress() : host;
  if (!address) {
    throw new Error("LOVEKEEP_FAKE_AUDIO_UPLOAD_ORIGIN is required: this computer has no network address for a phone to upload to");
  }
  return `http://${address}:${port}`;
};

export const originOnPort = (origin: string, listeningPort: number): string => {
  const url = new URL(origin);
  if (url.port === "0") url.port = String(listeningPort);
  return url.origin;
};

const appleAudiencesFrom = (env: Env, production: boolean) => {
  const appleAudiences = required(env, "APPLE_AUDIENCES").split(",").filter(Boolean);
  if (appleAudiences.length === 0) throw new Error("APPLE_AUDIENCES is required");
  const expoGoAllowed = env.LOVEKEEP_ALLOW_EXPO_GO === "1" && !production;
  if (appleAudiences.includes(EXPO_GO_AUDIENCE) && !expoGoAllowed) {
    throw new Error(
      `${EXPO_GO_AUDIENCE} is shared by every Expo Go project; set LOVEKEEP_ALLOW_EXPO_GO=1 to accept it in development`,
    );
  }
  return appleAudiences;
};

const FRONT_DOOR_HEADER = "lovekeep-caller-address";

const frontDoorHeaderFrom = (name: string): CallerAddressSource => {
  if (name.toLowerCase() !== FRONT_DOOR_HEADER) {
    throw new Error(
      `LOVEKEEP_CALLER_ADDRESS_HEADER must be ${FRONT_DOOR_HEADER}, the only header the front door overwrites: ${name}`,
    );
  }
  return { kind: "header", name: FRONT_DOOR_HEADER };
};

const callerAddressSourceFrom = (env: Env): CallerAddressSource => {
  const { LOVEKEEP_CALLER_ADDRESS_HEADER: header, LOVEKEEP_TRUSTED_PROXIES: proxies } = env;
  if (header !== undefined && proxies !== undefined) {
    throw new Error(
      "LOVEKEEP_CALLER_ADDRESS_HEADER and LOVEKEEP_TRUSTED_PROXIES can't both be set: a caller's address has one source",
    );
  }
  if (header !== undefined) return frontDoorHeaderFrom(header);
  return proxies === undefined ? { kind: "socket" } : { kind: "trusted-proxies", proxies: trustedProxiesFrom(proxies) };
};

const WholeNumber = z.string().regex(/^(0|[1-9]\d*)$/).transform(Number);
const ShutdownDrainSeconds = WholeNumber.pipe(z.number().max(LONGEST_DRAIN_SECONDS)).default(0);

const shutdownDrainSecondsFrom = ({ LOVEKEEP_SHUTDOWN_DRAIN_SECONDS: seconds }: Env) => {
  const parsed = ShutdownDrainSeconds.safeParse(seconds);
  if (!parsed.success) {
    throw new Error(
      `LOVEKEEP_SHUTDOWN_DRAIN_SECONDS must be a whole number of seconds from 0 to ${LONGEST_DRAIN_SECONDS}: ${seconds}`,
    );
  }
  return parsed.data;
};

type SettingsEveryAdapterSetReads = {
  readonly env: Env;
  readonly shutdownDrainSeconds: number;
  readonly production: boolean;
  readonly port: number;
  readonly callerAddressSource: CallerAddressSource;
};

const fakesConfigFrom = (
  { env, shutdownDrainSeconds, production, port, callerAddressSource }: SettingsEveryAdapterSetReads,
  machine: Machine,
): Config => {
  if (production) throw new Error("The all-fakes API can't run in production");
  const host = env.LOVEKEEP_LISTEN_ON_NETWORK === "1" ? "0.0.0.0" : "127.0.0.1";
  const audioUploadOrigin = fakeAudioUploadOriginFrom(env, host, port, machine.networkAddress);
  return { adapters: "fakes", host, shutdownDrainSeconds, port, callerAddressSource, audioUploadOrigin };
};

const postgresConfigFrom = (
  { env, shutdownDrainSeconds, production, port, callerAddressSource }: SettingsEveryAdapterSetReads,
  machine: Machine,
): Config => {
  const database = databaseFrom(env, machine);
  const appleAudiences = appleAudiencesFrom(env, production);
  const googleAudiences = googleAudiencesFrom(env.GOOGLE_AUDIENCES);
  const calendarInvites = calendarInvitesFrom(env, production);
  const hashingKey = hashingKeyFrom(env);
  const audioStorage = audioStorageFrom(env, production);
  const workQueue = workQueueFrom(env, production);
  if (production && !env.EXPO_ACCESS_TOKEN) throw new Error("EXPO_ACCESS_TOKEN is required in production");
  if (production && callerAddressSource.kind === "socket") {
    throw new Error(
      "LOVEKEEP_CALLER_ADDRESS_HEADER or LOVEKEEP_TRUSTED_PROXIES is required in production: behind a front door, every caller would otherwise share one request limit",
    );
  }
  return {
    adapters: "postgres",
    host: "0.0.0.0",
    shutdownDrainSeconds,
    port,
    callerAddressSource,
    database,
    appleAudiences,
    googleAudiences,
    calendarInvites,
    hashingKey,
    audioStorage,
    workQueue,
    ...(env.EXPO_ACCESS_TOKEN ? { expoAccessToken: env.EXPO_ACCESS_TOKEN } : {}),
  };
};

export const readConfig = (env: Env, machine: Machine): Config => {
  const shared: SettingsEveryAdapterSetReads = {
    env,
    shutdownDrainSeconds: shutdownDrainSecondsFrom(env),
    production: env.NODE_ENV === "production",
    port: env.PORT === undefined ? 3000 : parse(env, "PORT", env.LOVEKEEP_ADAPTERS === "fakes" ? PortOrWhicheverIsFree : Port),
    callerAddressSource: callerAddressSourceFrom(env),
  };
  if (env.LOVEKEEP_ADAPTERS === "fakes") return fakesConfigFrom(shared, machine);
  if (env.LOVEKEEP_ADAPTERS === "postgres") return postgresConfigFrom(shared, machine);
  throw new Error("LOVEKEEP_ADAPTERS is required: fakes or postgres");
};

export const readMigrateConfig = (env: Env, machine: Machine): { readonly database: DatabaseConnection } => ({
  database: databaseFrom(env, machine),
});

export type RemindersFunctionConfig = RemindersOnPostgresConfig & { readonly databaseUrl: string };

const isHostedInAzure = (env: Env) => env.WEBSITE_SITE_NAME !== undefined;

export const assertFunctionsEnvironment = (env: Env): void => {
  if (isHostedInAzure(env) && env.NODE_ENV !== "production") {
    throw new Error("NODE_ENV=production is required for the Functions in Azure");
  }
};

export const readRemindersFunctionConfig = (env: Env): RemindersFunctionConfig => {
  assertFunctionsEnvironment(env);
  const production = env.NODE_ENV === "production";
  const databaseUrl = required(env, "DATABASE_URL");
  if (production && !env.EXPO_ACCESS_TOKEN) throw new Error("EXPO_ACCESS_TOKEN is required in production");
  return { databaseUrl, ...(env.EXPO_ACCESS_TOKEN ? { expoAccessToken: env.EXPO_ACCESS_TOKEN } : {}) };
};

export type StoredAudioFunctionConfig = {
  readonly databaseUrl: string;
  readonly audioStorage: BlobAudioStoreConfig;
};

export const readStoredAudioFunctionConfig = (env: Env): StoredAudioFunctionConfig => {
  assertFunctionsEnvironment(env);
  const production = env.NODE_ENV === "production";
  return {
    databaseUrl: required(env, "DATABASE_URL"),
    audioStorage: audioStorageFrom(env, production),
  };
};

export type ProcessingReclaimFunctionConfig = {
  readonly databaseUrl: string;
  readonly workQueue: StorageQueueWorkQueueConfig;
};

export const readProcessingReclaimFunctionConfig = (env: Env): ProcessingReclaimFunctionConfig => {
  assertFunctionsEnvironment(env);
  const production = env.NODE_ENV === "production";
  return {
    databaseUrl: required(env, "DATABASE_URL"),
    workQueue: workQueueFrom(env, production),
  };
};
