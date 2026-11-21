import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { makeAppleIdentityVerifier } from "./apple-identity-verifier";
import { makeGoogleIdentityVerifier } from "./google-identity-verifier";
import { makeIdentityVerifierByProvider } from "./identity-verifier-by-provider";
import type { IdentityVerifier } from "./ports";

// Stand-ins for Apple's and Google's signing keys, each published as its
// provider's key set.
type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>;
let appleKey: KeyPair;
let googleKey: KeyPair;
let verifier: IdentityVerifier;

const APPLE_AUDIENCE = "app.kin";
const GOOGLE_AUDIENCE = "123456789012-kinios.apps.googleusercontent.com";

const keySet = async (key: KeyPair, kid: string) =>
  createLocalJWKSet({ keys: [{ ...(await exportJWK(key.publicKey)), kid, alg: "RS256" }] });

beforeAll(async () => {
  appleKey = await generateKeyPair("RS256");
  googleKey = await generateKeyPair("RS256");
  verifier = makeIdentityVerifierByProvider({
    apple: makeAppleIdentityVerifier({
      audiences: [APPLE_AUDIENCE],
      keys: await keySet(appleKey, "apple-key"),
    }),
    google: makeGoogleIdentityVerifier({
      audiences: [GOOGLE_AUDIENCE],
      keys: await keySet(googleKey, "google-key"),
    }),
  });
});

const appleToken = () =>
  new SignJWT({})
    .setProtectedHeader({ alg: "RS256", kid: "apple-key" })
    .setIssuer("https://appleid.apple.com")
    .setAudience(APPLE_AUDIENCE)
    .setSubject("001234.alex")
    .setExpirationTime("10m")
    .sign(appleKey.privateKey);

const googleToken = () =>
  new SignJWT({})
    .setProtectedHeader({ alg: "RS256", kid: "google-key" })
    .setIssuer("https://accounts.google.com")
    .setAudience(GOOGLE_AUDIENCE)
    .setSubject("110169484474386276334")
    .setExpirationTime("10m")
    .sign(googleKey.privateKey);

const refused = { ok: false, error: "invalid-identity-token" };

describe("identity verifier by provider", () => {
  it("checks an Apple token by Apple's rules", async () => {
    expect(await verifier.verify("apple", await appleToken())).toEqual({
      ok: true,
      value: { provider: "apple", subject: "001234.alex" },
    });
  });

  it("checks a Google token by Google's rules", async () => {
    expect(await verifier.verify("google", await googleToken())).toEqual({
      ok: true,
      value: { provider: "google", subject: "110169484474386276334" },
    });
  });

  it("refuses an Apple token presented as Google's", async () => {
    expect(await verifier.verify("google", await appleToken())).toEqual(refused);
  });

  it("refuses a Google token presented as Apple's", async () => {
    expect(await verifier.verify("apple", await googleToken())).toEqual(refused);
  });
});
