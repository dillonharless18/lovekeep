import { IdentityProvider } from "@kin/shared";
import type { Identity } from "../sessions/core";

// Members and sessions both store an identity as a provider and subject pair.
export const identityFromColumns = (provider: string, subject: string): Identity => ({
  provider: IdentityProvider.parse(provider),
  subject,
});
