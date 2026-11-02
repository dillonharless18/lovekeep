import { createRemoteJWKSet, type JWTVerifyGetKey } from "jose";
import { makeJwtIdentityVerifier } from "./jwt-identity-verifier";
import type { IdentityVerifier } from "./ports";

// Google documents both forms of its issuer.
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
// The `jwks_uri` in Google's OpenID discovery document.
const GOOGLE_KEYS_URL = new URL("https://www.googleapis.com/oauth2/v3/certs");

// Verifies a Google ID token: Google's RS256 signature, issuer, one of our
// OAuth client IDs as audience, and expiry. The identity is the token's `sub`,
// which Google never reuses; its email can change, so it's never the identity.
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
