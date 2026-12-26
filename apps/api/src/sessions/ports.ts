import type { IdentityProvider, Result } from "@lovekeep/shared";
import type { Identity } from "./core";

export type IdentityVerifier = {
  readonly verify: (
    provider: IdentityProvider,
    identityToken: string,
  ) => Promise<Result<Identity, "invalid-identity-token">>;
};

export type TokenGenerator = {
  readonly newToken: () => string;
};

export type SessionsRepository = {
  readonly save: (token: string, identity: Identity) => Promise<void>;
  readonly findIdentity: (token: string) => Promise<Identity | undefined>;
  readonly keepNewest: (identity: Identity, count: number) => Promise<void>;
  readonly endSessionsOf: (identity: Identity) => Promise<void>;
};
