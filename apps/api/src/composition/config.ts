import { z } from "zod";
import type { BlobAudioStoreConfig } from "../audio/blob-audio-store";

export type Config = {
  readonly host: string;
  readonly port: number;
  // Trusted by address, never by hop count, so a caller reaching the API
  // directly can't claim someone else's address.
  readonly trustedProxies?: readonly string[];
} & (
  | { readonly adapters: "fakes"; readonly audioUploadOrigin: string }
  | {
      readonly adapters: "postgres";
      readonly databaseUrl: string;
      readonly appleAudiences: readonly string[];
      readonly googleAudiences: readonly string[];
      readonly calendarInvites: CalendarInvitesConfig;
      readonly audioStorage: BlobAudioStoreConfig;
      readonly expoAccessToken?: string;
    }
);

export type CalendarInvitesConfig = {
  // Holds the resource's access key: never logged or repeated in an error.
  readonly connectionString: string;
  readonly senderAddress: string;
  readonly ledgerKey: string;
};

// Every Expo Go project shares this audience, so a token minted for any of
// them would be accepted. Only for trying sign-in from Expo Go in development.
const EXPO_GO_AUDIENCE = "host.exp.Exponent";

const GoogleClientId = z.string().regex(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);

const Port = z.coerce.number().int().min(1).max(65535);
const SenderAddress = z.email();

// Azure's free managed sender domain is for development: real users get
// invites from a verified Kin domain (spec, "Before productizing").
const AZURE_MANAGED_DOMAIN = /\.azurecomm\.net$/i;
const ProxyAddress = z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]);

type Env = Readonly<Record<string, string | undefined>>;

const parse = <T>(env: Env, name: string, schema: z.ZodType<T>): T => {
  const parsed = schema.safeParse(env[name]);
  if (!parsed.success) throw new Error(`${name} is invalid: ${env[name]}`);
  return parsed.data;
};

const trustedProxiesFrom = (list: string) => {
  const addresses = list.split(",").map((address) => address.trim());
  if (!addresses.every((address) => ProxyAddress.safeParse(address).success)) {
    throw new Error(`KIN_TRUSTED_PROXIES must list IP addresses or CIDR ranges: ${list}`);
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

const connectionStringParts = (value: string): ReadonlyMap<string, string> =>
  new Map(
    value.split(";").flatMap((part) => {
      const at = part.indexOf("=");
      return at > 0 ? [[part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim()] as const] : [];
    }),
  );

// "endpoint=https://<resource>.communication.azure.com/;accesskey=<key>". The
// key names' case varies between the portal and the docs. Only an https
// endpoint is accepted, since the key signs every request.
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

// The account key signs every upload slot, so the endpoint must be https
// unless KIN_AUDIO_STORAGE_EMULATOR=1 names Azurite, which serves http and
// is refused in production.
const audioStorageFrom = (env: Env, production: boolean): BlobAudioStoreConfig => {
  const name = "AZURE_STORAGE_CONNECTION_STRING";
  const connectionString = required(env, name);
  const emulator = env.KIN_AUDIO_STORAGE_EMULATOR === "1";
  if (emulator && production) throw new Error("KIN_AUDIO_STORAGE_EMULATOR can't be set in production");
  const parts = connectionStringParts(connectionString);
  const keys = connectionString
    .split(";")
    .flatMap((part) => (part.includes("=") ? [part.slice(0, part.indexOf("=")).trim().toLowerCase()] : []));
  const blobEndpoint = parts.get("blobendpoint");
  const usesHttp =
    parts.has("usedevelopmentstorage") ||
    parts.get("defaultendpointsprotocol")?.toLowerCase() !== "https" ||
    (blobEndpoint !== undefined && !blobEndpoint.toLowerCase().startsWith("https:"));
  const wellFormed =
    new Set(keys).size === keys.length && parts.has("defaultendpointsprotocol") && !!parts.get("accountname");
  if (!wellFormed || !parts.get("accountkey") || (usesHttp && !emulator)) {
    throw new Error(
      `${name} must name DefaultEndpointsProtocol, the account and its key, each once, over https unless KIN_AUDIO_STORAGE_EMULATOR=1 (the value isn't shown: it holds a secret)`,
    );
  }
  return { connectionString, containerPrefix: AUDIO_CONTAINER_PREFIX, ...(emulator ? { emulator: true } : {}) };
};

const MIN_LEDGER_KEY_BYTES = 32;

const ledgerKeyFrom = (env: Env) => {
  const name = "KIN_INVITE_LEDGER_KEY";
  const key = required(env, name);
  if (Buffer.byteLength(key, "utf8") < MIN_LEDGER_KEY_BYTES) {
    throw new Error(`${name} must be at least ${MIN_LEDGER_KEY_BYTES} bytes (the value isn't shown: it's a secret)`);
  }
  return key;
};

const calendarInvitesFrom = (env: Env, production: boolean): CalendarInvitesConfig => {
  const connectionString = connectionStringFrom(env);
  const senderAddress = parse(env, "KIN_INVITE_SENDER_ADDRESS", SenderAddress);
  if (production && AZURE_MANAGED_DOMAIN.test(senderAddress)) {
    throw new Error(
      "KIN_INVITE_SENDER_ADDRESS is on Azure's managed test domain (azurecomm.net); production sends from a verified Kin domain",
    );
  }
  return { connectionString, senderAddress, ledgerKey: ledgerKeyFrom(env) };
};

const UploadOrigin = z.url({ protocol: /^https?$/ }).refine((url) => URL.parse(url)?.origin === url);

const fakeAudioUploadOriginFrom = (
  env: Env,
  host: string,
  port: number,
  networkAddress: () => string | undefined,
): string => {
  if (env.KIN_FAKE_AUDIO_UPLOAD_ORIGIN !== undefined) return parse(env, "KIN_FAKE_AUDIO_UPLOAD_ORIGIN", UploadOrigin);
  const address = host === "0.0.0.0" ? networkAddress() : host;
  if (!address) {
    throw new Error("KIN_FAKE_AUDIO_UPLOAD_ORIGIN is required: this computer has no network address for a phone to upload to");
  }
  return `http://${address}:${port}`;
};

export const readConfig = (
  env: Env,
  machine: { readonly networkAddress: () => string | undefined } = { networkAddress: () => undefined },
): Config => {
  const production = env.NODE_ENV === "production";
  const port = env.PORT === undefined ? 3000 : parse(env, "PORT", Port);
  const trustedProxies =
    env.KIN_TRUSTED_PROXIES === undefined
      ? {}
      : { trustedProxies: trustedProxiesFrom(env.KIN_TRUSTED_PROXIES) };
  const adapters = env.KIN_ADAPTERS;

  if (adapters === "fakes") {
    if (production) throw new Error("The all-fakes API can't run in production");
    // The fakes accept a public dev token, so they stay on this computer
    // unless a phone on the local network needs to reach them.
    const host = env.KIN_LISTEN_ON_NETWORK === "1" ? "0.0.0.0" : "127.0.0.1";
    const audioUploadOrigin = fakeAudioUploadOriginFrom(env, host, port, machine.networkAddress);
    return { adapters, host, port, audioUploadOrigin, ...trustedProxies };
  }

  if (adapters === "postgres") {
    const databaseUrl = required(env, "DATABASE_URL");
    const appleAudiences = required(env, "APPLE_AUDIENCES").split(",").filter(Boolean);
    if (appleAudiences.length === 0) throw new Error("APPLE_AUDIENCES is required");
    const expoGoAllowed = env.KIN_ALLOW_EXPO_GO === "1" && !production;
    if (appleAudiences.includes(EXPO_GO_AUDIENCE) && !expoGoAllowed) {
      throw new Error(
        `${EXPO_GO_AUDIENCE} is shared by every Expo Go project; set KIN_ALLOW_EXPO_GO=1 to accept it in development`,
      );
    }
    const googleAudiences = googleAudiencesFrom(env.GOOGLE_AUDIENCES);
    const calendarInvites = calendarInvitesFrom(env, production);
    const audioStorage = audioStorageFrom(env, production);
    if (production && !env.EXPO_ACCESS_TOKEN) throw new Error("EXPO_ACCESS_TOKEN is required in production");
    return {
      adapters,
      host: "0.0.0.0",
      port,
      ...trustedProxies,
      databaseUrl,
      appleAudiences,
      googleAudiences,
      calendarInvites,
      audioStorage,
      ...(env.EXPO_ACCESS_TOKEN ? { expoAccessToken: env.EXPO_ACCESS_TOKEN } : {}),
    };
  }

  throw new Error("KIN_ADAPTERS is required: fakes or postgres");
};
