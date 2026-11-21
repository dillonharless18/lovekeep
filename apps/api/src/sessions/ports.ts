import type { IdentityProvider, Result } from "@kin/shared";
import type { Identity } from "./core";

// Checks an identity token from Apple (or, from ticket 03, Google) and says
// who it vouches for.
export type IdentityVerifier = {
  readonly verify: (
    provider: IdentityProvider,
    identityToken: string,
  ) => Promise<Result<Identity, "invalid-identity-token">>;
};

// Unguessable session tokens.
export type TokenGenerator = {
  readonly newToken: () => string;
};

export type SessionsRepository = {
  readonly save: (token: string, identity: Identity) => Promise<void>;
  readonly findIdentity: (token: string) => Promise<Identity | undefined>;
  // Ends all but the identity's `count` most recently saved sessions.
  readonly keepNewest: (identity: Identity, count: number) => Promise<void>;
  // Ends every session of the identity, on every device.
  readonly endSessionsOf: (identity: Identity) => Promise<void>;
};
