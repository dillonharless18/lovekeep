import { err, ok, type IdentityProvider } from "@kin/shared";
import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { IdentityVerifier } from "./ports";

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

type JwtVerifierConfig = {
  readonly provider: IdentityProvider;
  readonly issuers: readonly string[];
  readonly audiences: readonly string[];
  readonly keys: JWTVerifyGetKey;
};

// Verifies an identity token that a provider signs as an RS256 JWT: the
// provider's signature, one of its issuers, one of our audiences and expiry.
// The token's subject becomes the provider's Identity. With no audiences the
// provider is off: every token is refused, and its keys are never fetched.
export const makeJwtIdentityVerifier = (config: JwtVerifierConfig): IdentityVerifier =>
  config.audiences.length === 0 ? refuseEveryToken : verifyWith(config);

const refuseEveryToken: IdentityVerifier = {
  verify: async () => err("invalid-identity-token"),
};

const verifyWith = (config: JwtVerifierConfig): IdentityVerifier => ({
  verify: async (_provider, identityToken) => {
    try {
      const { payload } = await jwtVerify(identityToken, config.keys, {
        issuer: [...config.issuers],
        audience: [...config.audiences],
        algorithms: ["RS256"],
        // jose checks `exp` only when it's present; a token must have one.
        requiredClaims: ["exp"],
      });
      return payload.sub
        ? ok({ provider: config.provider, subject: payload.sub })
        : err("invalid-identity-token");
    } catch (error) {
      // A bad token is an expected failure. Anything else, such as the
      // provider's keys being unreachable, is an infrastructure failure and
      // throws.
      if (tokenProblems.some((problem) => error instanceof problem)) {
        return err("invalid-identity-token");
      }
      throw error;
    }
  },
});
