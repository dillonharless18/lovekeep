import { describe, expect, it } from "vitest";
import { readConfig } from "./config";

const postgres = {
  KIN_ADAPTERS: "postgres",
  DATABASE_URL: "postgres://localhost/kin",
  APPLE_AUDIENCES: "app.kin",
};

const GOOGLE_IOS_CLIENT = "123456789012-a1b2c3d4e5f6.apps.googleusercontent.com";
const GOOGLE_WEB_CLIENT = "123456789012-f6e5d4c3b2a1.apps.googleusercontent.com";

describe("readConfig", () => {
  it("requires the adapters to be chosen explicitly", () => {
    expect(() => readConfig({})).toThrow(/KIN_ADAPTERS/);
  });

  it("keeps the all-fakes API on this computer by default", () => {
    expect(readConfig({ KIN_ADAPTERS: "fakes" })).toEqual({
      adapters: "fakes",
      host: "127.0.0.1",
      port: 3000,
    });
  });

  it("opens the all-fakes API to the local network only when asked, for a phone", () => {
    expect(readConfig({ KIN_ADAPTERS: "fakes", KIN_LISTEN_ON_NETWORK: "1" })).toMatchObject({
      host: "0.0.0.0",
    });
  });

  it.each(["abc", "0", "70000", "8080.5"])("refuses a PORT of %s", (port) => {
    expect(() => readConfig({ KIN_ADAPTERS: "fakes", PORT: port })).toThrow(/PORT/);
  });

  it("trusts the proxies it's given by address", () => {
    expect(
      readConfig({ ...postgres, KIN_TRUSTED_PROXIES: "10.0.0.0/8, 192.168.1.5" }),
    ).toMatchObject({ trustedProxies: ["10.0.0.0/8", "192.168.1.5"] });
  });

  it("trusts no proxy unless given its addresses", () => {
    expect(readConfig(postgres)).not.toHaveProperty("trustedProxies");
  });

  it.each(["true", "1", "everything", "10.0.0.0/99"])(
    "refuses a trusted proxy of %s, which isn't an address or range",
    (value) => {
      expect(() => readConfig({ ...postgres, KIN_TRUSTED_PROXIES: value })).toThrow(
        /KIN_TRUSTED_PROXIES/,
      );
    },
  );

  it("refuses the all-fakes API in production", () => {
    expect(() => readConfig({ KIN_ADAPTERS: "fakes", NODE_ENV: "production" })).toThrow(
      /production/,
    );
  });

  it("reads the Postgres configuration", () => {
    expect(readConfig({ ...postgres, PORT: "8080" })).toEqual({
      adapters: "postgres",
      host: "0.0.0.0",
      port: 8080,
      databaseUrl: "postgres://localhost/kin",
      appleAudiences: ["app.kin"],
      googleAudiences: [],
    });
  });

  it("accepts Google tokens for the OAuth client IDs it's given", () => {
    expect(
      readConfig({
        ...postgres,
        GOOGLE_AUDIENCES: `${GOOGLE_IOS_CLIENT}, ${GOOGLE_WEB_CLIENT}`,
      }),
    ).toMatchObject({ googleAudiences: [GOOGLE_IOS_CLIENT, GOOGLE_WEB_CLIENT] });
  });

  it("leaves Google sign-in off in development until a Google client is configured", () => {
    expect(readConfig(postgres)).toMatchObject({ googleAudiences: [] });
  });

  it("requires GOOGLE_AUDIENCES in production, where the app offers Google", () => {
    expect(() => readConfig({ ...postgres, NODE_ENV: "production" })).toThrow(/GOOGLE_AUDIENCES/);
    expect(
      readConfig({ ...postgres, NODE_ENV: "production", GOOGLE_AUDIENCES: GOOGLE_IOS_CLIENT }),
    ).toMatchObject({ googleAudiences: [GOOGLE_IOS_CLIENT] });
  });

  it.each(["app.kin", "host.exp.Exponent", "*", "kin.apps.googleusercontent.com", ","])(
    "refuses a Google audience of %s, which isn't a Google OAuth client ID",
    (value) => {
      expect(() => readConfig({ ...postgres, GOOGLE_AUDIENCES: value })).toThrow(
        /GOOGLE_AUDIENCES/,
      );
    },
  );

  it.each(["DATABASE_URL", "APPLE_AUDIENCES"])("requires %s for Postgres", (name) => {
    expect(() => readConfig({ ...postgres, [name]: "" })).toThrow(name);
  });

  it("refuses Expo Go's shared audience unless the dev flag allows it", () => {
    const withExpoGo = { ...postgres, APPLE_AUDIENCES: "app.kin,host.exp.Exponent" };

    expect(() => readConfig(withExpoGo)).toThrow(/host\.exp\.Exponent/);
    expect(readConfig({ ...withExpoGo, KIN_ALLOW_EXPO_GO: "1" })).toMatchObject({
      appleAudiences: ["app.kin", "host.exp.Exponent"],
    });
  });

  it("refuses Expo Go's shared audience in production even with the dev flag", () => {
    expect(() =>
      readConfig({
        ...postgres,
        APPLE_AUDIENCES: "host.exp.Exponent",
        KIN_ALLOW_EXPO_GO: "1",
        NODE_ENV: "production",
      }),
    ).toThrow(/host\.exp\.Exponent/);
  });
});
