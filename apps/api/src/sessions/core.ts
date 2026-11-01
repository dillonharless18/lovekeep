import type { IdentityProvider } from "@kin/shared";

// Who someone is, as an identity provider vouches for it. Stable across
// sign-ins, so it's what links a Member to the person holding the phone.
export type ExternalIdentity = {
  readonly provider: IdentityProvider;
  readonly subject: string;
};

export const sameIdentity = (a: ExternalIdentity, b: ExternalIdentity) =>
  a.provider === b.provider && a.subject === b.subject;
