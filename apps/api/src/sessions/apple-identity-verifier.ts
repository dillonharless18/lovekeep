import { createRemoteJWKSet, type JWTVerifyGetKey } from "jose";
import { makeJwtIdentityVerifier } from "./jwt-identity-verifier";
import type { IdentityVerifier } from "./ports";

const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_KEYS_URL = new URL("https://appleid.apple.com/auth/keys");

// Verifies a Sign in with Apple identity token: Apple's signature, issuer,
// one of our audiences (the app's bundle id; `host.exp.Exponent` in Expo Go)
// and expiry.
export const makeAppleIdentityVerifier = (config: {
  readonly audiences: readonly string[];
  readonly keys?: JWTVerifyGetKey;
}): IdentityVerifier =>
  makeJwtIdentityVerifier({
    provider: "apple",
    issuers: [APPLE_ISSUER],
    audiences: config.audiences,
    keys: config.keys ?? createRemoteJWKSet(APPLE_KEYS_URL),
  });
