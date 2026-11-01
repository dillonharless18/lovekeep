import type { IdentityProvider } from "@kin/shared";

// Who someone is, as an identity provider vouches for it. Stable across
// sign-ins, so it's what links a Member to the person holding the phone.
export type Identity = {
  readonly provider: IdentityProvider;
  readonly subject: string;
};

export const sameIdentity = (a: Identity, b: Identity) =>
  a.provider === b.provider && a.subject === b.subject;

// Each identity keeps at most this many sessions (one per device, with room
// to spare); signing in again ends the oldest.
export const MAX_SESSIONS_PER_IDENTITY = 10;
