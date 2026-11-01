import type { IdentityProvider, Result } from "@kin/shared";
import type { ExternalIdentity } from "./core";

// Checks an identity token from Apple (or, from ticket 03, Google) and says
// who it vouches for.
export type IdentityVerifier = {
  readonly verify: (
    provider: IdentityProvider,
    identityToken: string,
  ) => Promise<Result<ExternalIdentity, "invalid-identity-token">>;
};

// Unguessable session tokens.
export type TokenGenerator = {
  readonly newToken: () => string;
};

export type SessionsRepository = {
  readonly save: (token: string, identity: ExternalIdentity) => Promise<void>;
  readonly findIdentity: (token: string) => Promise<ExternalIdentity | undefined>;
};
