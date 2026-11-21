import type { Result } from "@kin/shared";
import type { ComponentType } from "react";
import type { ProviderSignInError } from "../session/core";

export type ProviderCredential = {
  readonly identityToken: string;
  // Apple shares the given name on someone's first sign-in only; Google on
  // every sign-in.
  readonly givenName?: string;
};

export type ProviderSignIn = {
  readonly isAvailable: () => Promise<boolean>;
  readonly signIn: () => Promise<Result<ProviderCredential, ProviderSignInError>>;
  // The provider's own button, which its branding guidelines require.
  readonly Button: ComponentType<{ readonly onPress: () => void }>;
};
