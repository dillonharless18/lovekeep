import { createRemoteJWKSet, type JWTVerifyGetKey } from "jose";
import { makeJwtIdentityVerifier } from "./jwt-identity-verifier";
import type { IdentityVerifier } from "./ports";

// Google documents both forms of its issuer.
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
// The `jwks_uri` in Google's OpenID discovery document.
const GOOGLE_KEYS_URL = new URL("https://www.googleapis.com/oauth2/v3/certs");

// Google never reuses a `sub`, but an account's email can change, so the
// email is never the identity.
export const makeGoogleIdentityVerifier = (config: {
  readonly audiences: readonly string[];
  readonly keys?: JWTVerifyGetKey;
}): IdentityVerifier =>
  makeJwtIdentityVerifier({
    provider: "google",
    issuers: GOOGLE_ISSUERS,
    audiences: config.audiences,
    keys: config.keys ?? createRemoteJWKSet(GOOGLE_KEYS_URL),
  });
