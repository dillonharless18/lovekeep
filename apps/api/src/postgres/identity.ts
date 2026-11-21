import { IdentityProvider } from "@kin/shared";
import type { Identity } from "../sessions/core";

export const identityFromColumns = (provider: string, subject: string): Identity => ({
  provider: IdentityProvider.parse(provider),
  subject,
});
