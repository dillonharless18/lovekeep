import { IdentityProvider } from "@kin/shared";
import type { ExternalIdentity } from "../sessions/core";

// Members and sessions both store an identity as a provider and subject pair.
export const identityFromColumns = (provider: string, subject: string): ExternalIdentity => ({
  provider: IdentityProvider.parse(provider),
  subject,
});
