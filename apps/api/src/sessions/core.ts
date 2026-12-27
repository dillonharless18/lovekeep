import type { IdentityProvider } from "@lovekeep/shared";

export type Identity = {
  readonly provider: IdentityProvider;
  readonly subject: string;
};

export const sameIdentity = (a: Identity, b: Identity) =>
  a.provider === b.provider && a.subject === b.subject;

export const MAX_SESSIONS_PER_IDENTITY = 10;
