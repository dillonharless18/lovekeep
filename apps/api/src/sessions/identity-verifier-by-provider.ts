import type { IdentityProvider } from "@lovekeep/shared";
import type { IdentityVerifier } from "./ports";

// A token is always checked by the rules of the provider it claims, so one
// provider's token can't pass as another's.
export const makeIdentityVerifierByProvider = (
  verifiers: Readonly<Record<IdentityProvider, IdentityVerifier>>,
): IdentityVerifier => ({
  verify: (provider, identityToken) => verifiers[provider].verify(provider, identityToken),
});
