import { err, ok } from "@kin/shared";
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { IdentityVerifier } from "./ports";

const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_KEYS_URL = new URL("https://appleid.apple.com/auth/keys");

// What jose throws when the token itself is at fault.
const tokenProblems = [
  errors.JWSInvalid,
  errors.JWTInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWTClaimValidationFailed,
  errors.JWTExpired,
  errors.JWKSNoMatchingKey,
  errors.JWKSMultipleMatchingKeys,
  errors.JOSEAlgNotAllowed,
];

// Verifies a Sign in with Apple identity token: Apple's signature, issuer,
// one of our audiences (the app's bundle id; `host.exp.Exponent` in Expo Go)
// and expiry.
export const makeAppleIdentityVerifier = (config: {
  readonly audiences: readonly string[];
  readonly keys?: JWTVerifyGetKey;
}): IdentityVerifier => {
  const keys = config.keys ?? createRemoteJWKSet(APPLE_KEYS_URL);

  return {
    verify: async (_provider, identityToken) => {
      try {
        const { payload } = await jwtVerify(identityToken, keys, {
          issuer: APPLE_ISSUER,
          audience: [...config.audiences],
          algorithms: ["RS256"],
        });
        return payload.sub
          ? ok({ provider: "apple", subject: payload.sub })
          : err("invalid-identity-token");
      } catch (error) {
        // A bad token is an expected failure. Anything else, such as Apple's
        // keys being unreachable, is an infrastructure failure and throws.
        if (tokenProblems.some((problem) => error instanceof problem)) {
          return err("invalid-identity-token");
        }
        throw error;
      }
    },
  };
};
