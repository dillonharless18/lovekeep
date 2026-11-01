import { describe, expect, it } from "vitest";
import { readConfig } from "./config";

const postgres = {
  KIN_ADAPTERS: "postgres",
  DATABASE_URL: "postgres://localhost/kin",
  APPLE_AUDIENCES: "app.kin",
};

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

  it("trusts the given number of proxy hops when deployed behind a proxy", () => {
    expect(readConfig({ ...postgres, KIN_TRUSTED_PROXY_HOPS: "1" })).toMatchObject({
      trustProxy: 1,
    });
  });

  it("trusts no proxy unless told how many hops", () => {
    expect(readConfig(postgres)).not.toHaveProperty("trustProxy");
    expect(() => readConfig({ ...postgres, KIN_TRUSTED_PROXY_HOPS: "true" })).toThrow(
      /KIN_TRUSTED_PROXY_HOPS/,
    );
  });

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
    });
  });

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
