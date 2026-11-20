import { createLocalJWKSet, createRemoteJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { beforeAll, describe, expect, it } from "vitest";
import { makeGoogleIdentityVerifier } from "./google-identity-verifier";

// Real Google ID tokens can't be minted in a test, so these stand in for
// Google's signing key and published key set.
type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>;
let googleKey: KeyPair;
let impostorKey: KeyPair;
let verifier: ReturnType<typeof makeGoogleIdentityVerifier>;

const KIN_CLIENT_ID = "123456789012-kinios.apps.googleusercontent.com";

beforeAll(async () => {
  googleKey = await generateKeyPair("RS256");
  impostorKey = await generateKeyPair("RS256");
  const publicJwk = { ...(await exportJWK(googleKey.publicKey)), kid: "google-key", alg: "RS256" };
  verifier = makeGoogleIdentityVerifier({
    audiences: [KIN_CLIENT_ID],
    keys: createLocalJWKSet({ keys: [publicJwk] }),
  });
});

const googleToken = (
  overrides: { issuer?: string; audience?: string; expiresAt?: string | number; key?: KeyPair } = {},
) =>
  new SignJWT({ email: "alex@gmail.com", email_verified: true })
    .setProtectedHeader({ alg: "RS256", kid: "google-key" })
    .setIssuer(overrides.issuer ?? "https://accounts.google.com")
    .setAudience(overrides.audience ?? KIN_CLIENT_ID)
    .setSubject("110169484474386276334")
    .setIssuedAt()
    .setExpirationTime(overrides.expiresAt ?? "10m")
    .sign((overrides.key ?? googleKey).privateKey);

const refused = { ok: false, error: "invalid-identity-token" };

describe("Google identity verifier", () => {
  // Google documents both forms of its issuer.
  it.each(["https://accounts.google.com", "accounts.google.com"])(
    "returns the Google identity for a token Google signed for Kin, issued as %s",
    async (issuer) => {
      expect(await verifier.verify("google", await googleToken({ issuer }))).toEqual({
        ok: true,
        value: { provider: "google", subject: "110169484474386276334" },
      });
    },
  );

  it.each([
    ["signed by another key", () => googleToken({ key: impostorKey })],
    ["issued by someone other than Google", () => googleToken({ issuer: "https://evil.example" })],
    ["issued by Apple", () => googleToken({ issuer: "https://appleid.apple.com" })],
    [
      "meant for another app",
      () => googleToken({ audience: "999999999999-other.apps.googleusercontent.com" }),
    ],
    ["that has expired", () => googleToken({ expiresAt: Math.floor(Date.now() / 1000) - 60 })],
  ])("refuses a token %s", async (_, makeToken) => {
    expect(await verifier.verify("google", await makeToken())).toEqual(refused);
  });

  it("refuses a token signed with an algorithm Google doesn't use", async () => {
    const ecKey = await generateKeyPair("ES256");
    const ecVerifier = makeGoogleIdentityVerifier({
      audiences: [KIN_CLIENT_ID],
      keys: createLocalJWKSet({
        keys: [{ ...(await exportJWK(ecKey.publicKey)), kid: "ec-key", alg: "ES256" }],
      }),
    });
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "ec-key" })
      .setIssuer("https://accounts.google.com")
      .setAudience(KIN_CLIENT_ID)
      .setSubject("110169484474386276334")
      .setExpirationTime("10m")
      .sign(ecKey.privateKey);

    expect(await ecVerifier.verify("google", token)).toEqual(refused);
  });

  it("refuses every token while no Google client is configured, without fetching keys", async () => {
    // Unreachable keys would make a key fetch throw, so a refusal shows none
    // was attempted.
    const googleDown = createServer((_, response) => response.writeHead(500).end());
    await new Promise<void>((resolve) => googleDown.listen(0, resolve));
    const { port } = googleDown.address() as AddressInfo;
    const offVerifier = makeGoogleIdentityVerifier({
      audiences: [],
      keys: createRemoteJWKSet(new URL(`http://localhost:${port}/oauth2/v3/certs`)),
    });

    try {
      expect(await offVerifier.verify("google", await googleToken())).toEqual(refused);
    } finally {
      googleDown.close();
    }
  });

  it("throws when Google's keys can't be fetched, rather than blaming the token", async () => {
    const googleDown = createServer((_, response) => response.writeHead(500).end());
    await new Promise<void>((resolve) => googleDown.listen(0, resolve));
    const { port } = googleDown.address() as AddressInfo;
    const outageVerifier = makeGoogleIdentityVerifier({
      audiences: [KIN_CLIENT_ID],
      keys: createRemoteJWKSet(new URL(`http://localhost:${port}/oauth2/v3/certs`)),
    });

    try {
      await expect(outageVerifier.verify("google", await googleToken())).rejects.toThrow();
    } finally {
      googleDown.close();
    }
  });

  it("refuses a token that never expires", async () => {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "google-key" })
      .setIssuer("https://accounts.google.com")
      .setAudience(KIN_CLIENT_ID)
      .setSubject("110169484474386276334")
      .setIssuedAt()
      .sign(googleKey.privateKey);

    expect(await verifier.verify("google", token)).toEqual({
      ok: false,
      error: "invalid-identity-token",
    });
  });

  it("refuses something that isn't a token at all", async () => {
    expect(await verifier.verify("google", "not-a-jwt")).toEqual(refused);
  });
});
