import { createLocalJWKSet, createRemoteJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { beforeAll, describe, expect, it } from "vitest";
import { makeAppleIdentityVerifier } from "./apple-identity-verifier";

type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>;
let appleKey: KeyPair;
let impostorKey: KeyPair;
let verifier: ReturnType<typeof makeAppleIdentityVerifier>;

beforeAll(async () => {
  appleKey = await generateKeyPair("RS256");
  impostorKey = await generateKeyPair("RS256");
  const publicJwk = { ...(await exportJWK(appleKey.publicKey)), kid: "apple-key", alg: "RS256" };
  verifier = makeAppleIdentityVerifier({
    audiences: ["app.lovekeep"],
    keys: createLocalJWKSet({ keys: [publicJwk] }),
  });
});

const appleToken = (
  overrides: {
    issuer?: string;
    audience?: string;
    expiresAt?: string | number | null;
    key?: KeyPair;
  } = {},
) => {
  const token = new SignJWT({})
    .setProtectedHeader({ alg: "RS256", kid: "apple-key" })
    .setIssuer(overrides.issuer ?? "https://appleid.apple.com")
    .setAudience(overrides.audience ?? "app.lovekeep")
    .setSubject("001234.alex")
    .setIssuedAt();
  const expiresAt = overrides.expiresAt === undefined ? "10m" : overrides.expiresAt;
  if (expiresAt !== null) token.setExpirationTime(expiresAt);
  return token.sign((overrides.key ?? appleKey).privateKey);
};

const refused = { ok: false, error: "invalid-identity-token" };

describe("Apple identity verifier", () => {
  it("returns the Apple identity for a token Apple signed for Lovekeep", async () => {
    expect(await verifier.verify("apple", await appleToken())).toEqual({
      ok: true,
      value: { provider: "apple", subject: "001234.alex" },
    });
  });

  it.each([
    ["signed by another key", () => appleToken({ key: impostorKey })],
    ["issued by someone other than Apple", () => appleToken({ issuer: "https://evil.example" })],
    ["meant for another app", () => appleToken({ audience: "com.other.app" })],
    ["that has expired", () => appleToken({ expiresAt: Math.floor(Date.now() / 1000) - 60 })],
    ["that never expires", () => appleToken({ expiresAt: null })],
  ])("refuses a token %s", async (_, makeToken) => {
    expect(await verifier.verify("apple", await makeToken())).toEqual(refused);
  });

  it("refuses a token signed with an algorithm Apple doesn't use", async () => {
    const ecKey = await generateKeyPair("ES256");
    const ecVerifier = makeAppleIdentityVerifier({
      audiences: ["app.lovekeep"],
      keys: createLocalJWKSet({
        keys: [{ ...(await exportJWK(ecKey.publicKey)), kid: "ec-key", alg: "ES256" }],
      }),
    });
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "ec-key" })
      .setIssuer("https://appleid.apple.com")
      .setAudience("app.lovekeep")
      .setSubject("001234.alex")
      .setExpirationTime("10m")
      .sign(ecKey.privateKey);

    expect(await ecVerifier.verify("apple", token)).toEqual(refused);
  });

  it("throws when Apple's keys can't be fetched, rather than blaming the token", async () => {
    const appleDown = createServer((_, response) => response.writeHead(500).end());
    await new Promise<void>((resolve) => appleDown.listen(0, resolve));
    const { port } = appleDown.address() as AddressInfo;
    const outageVerifier = makeAppleIdentityVerifier({
      audiences: ["app.lovekeep"],
      keys: createRemoteJWKSet(new URL(`http://localhost:${port}/auth/keys`)),
    });

    try {
      await expect(outageVerifier.verify("apple", await appleToken())).rejects.toThrow();
    } finally {
      appleDown.close();
    }
  });

  it("refuses a token whose header demands an extension Lovekeep doesn't support", async () => {
    const header = Buffer.from(
      JSON.stringify({ alg: "RS256", kid: "apple-key", crit: ["x-lovekeep-extension"], "x-lovekeep-extension": 1 }),
    ).toString("base64url");

    expect(await verifier.verify("apple", `${header}.e30.AA`)).toEqual(refused);
  });

  it("refuses something that isn't a token at all", async () => {
    expect(await verifier.verify("apple", "not-a-jwt")).toEqual(refused);
  });
});
