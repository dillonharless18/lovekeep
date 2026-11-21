import type { Result } from "@kin/shared";
import type { ComponentType } from "react";
import type { ProviderSignInError } from "../session/core";

// What an identity provider's own sign-in sheet hands back.
export type ProviderCredential = {
  readonly identityToken: string;
  // The person's given name, when the provider shares it. Apple shares it on
  // someone's first sign-in only; Google on every sign-in.
  readonly givenName?: string;
};

// Signing in with one identity provider (Apple or Google) on this device.
export type ProviderSignIn = {
  readonly isAvailable: () => Promise<boolean>;
  readonly signIn: () => Promise<Result<ProviderCredential, ProviderSignInError>>;
  // The provider's own button, which its branding guidelines require.
  readonly Button: ComponentType<{ readonly onPress: () => void }>;
};
