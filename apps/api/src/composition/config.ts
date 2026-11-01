// What the API's entry point reads from its environment. A misconfigured
// server refuses to start rather than run unsafely.
export type Config = { readonly host: string; readonly port: number } & (
  | { readonly adapters: "fakes" }
  | {
      readonly adapters: "postgres";
      readonly databaseUrl: string;
      readonly appleAudiences: readonly string[];
    }
);

// Every Expo Go project shares this audience, so a token minted for any of
// them would be accepted. Only for trying sign-in from Expo Go in development.
const EXPO_GO_AUDIENCE = "host.exp.Exponent";

type Env = Readonly<Record<string, string | undefined>>;

const required = (env: Env, name: string) => {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

export const readConfig = (env: Env): Config => {
  const production = env.NODE_ENV === "production";
  const port = Number(env.PORT ?? 3000);
  const adapters = env.KIN_ADAPTERS;

  if (adapters === "fakes") {
    if (production) throw new Error("The all-fakes API can't run in production");
    // The fakes accept a public dev token, so they stay on this computer
    // unless a phone on the local network needs to reach them.
    const host = env.KIN_LISTEN_ON_NETWORK === "1" ? "0.0.0.0" : "127.0.0.1";
    return { adapters, host, port };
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
    return { adapters, host: "0.0.0.0", port, databaseUrl, appleAudiences };
  }

  throw new Error("KIN_ADAPTERS is required: fakes or postgres");
};
