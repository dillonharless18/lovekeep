import { z } from "zod";

// What the API's entry point reads from its environment. A misconfigured
// server refuses to start rather than run unsafely.
export type Config = {
  readonly host: string;
  readonly port: number;
  // The addresses (or ranges) of the proxies in front of the API, trusted to
  // report the caller's address. Trust goes by address, never by hop count,
  // so a caller reaching the API directly can't claim to be someone else.
  readonly trustedProxies?: readonly string[];
} & (
  | { readonly adapters: "fakes" }
  | {
      readonly adapters: "postgres";
      readonly databaseUrl: string;
      readonly appleAudiences: readonly string[];
      // Kin's Google OAuth client IDs. Empty means Google sign-in is off.
      readonly googleAudiences: readonly string[];
    }
);

// Every Expo Go project shares this audience, so a token minted for any of
// them would be accepted. Only for trying sign-in from Expo Go in development.
const EXPO_GO_AUDIENCE = "host.exp.Exponent";

// The shape of a Google OAuth client ID, such as
// `123456789012-abc123.apps.googleusercontent.com`.
const GoogleClientId = z.string().regex(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);

const Port = z.coerce.number().int().min(1).max(65535);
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

const googleAudiencesFrom = (list: string | undefined, production: boolean) => {
  // Without a Google client, development runs with Google sign-in off. In
  // production the app offers Google, so the server must accept it.
  if (list === undefined) {
    if (production) throw new Error("GOOGLE_AUDIENCES is required in production");
    return [];
  }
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

export const readConfig = (env: Env): Config => {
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
    return { adapters, host, port, ...trustedProxies };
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
    const googleAudiences = googleAudiencesFrom(env.GOOGLE_AUDIENCES, production);
    return {
      adapters,
      host: "0.0.0.0",
      port,
      ...trustedProxies,
      databaseUrl,
      appleAudiences,
      googleAudiences,
    };
  }

  throw new Error("KIN_ADAPTERS is required: fakes or postgres");
};
