import { err, ok } from "@lovekeep/shared";
import type { Identity } from "./core";
import type { IdentityVerifier } from "./ports";

export const makeFakeIdentityVerifier = () => {
  const identities = new Map<string, Identity>();

  const verifier: IdentityVerifier = {
    verify: async (provider, identityToken) => {
      const identity = identities.get(identityToken);
      return identity && identity.provider === provider
        ? ok(identity)
        : err("invalid-identity-token");
    },
  };

  return {
    ...verifier,
    register: (identityToken: string, identity: Identity) => {
      identities.set(identityToken, identity);
    },
  };
};
