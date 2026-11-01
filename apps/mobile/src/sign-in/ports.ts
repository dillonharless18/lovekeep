import type { Result } from "@kin/shared";
import type { ComponentType } from "react";
import type { AppleSignInError } from "../session/core";

export type AppleCredential = {
  readonly identityToken: string;
  // Apple shares the name only on someone's first sign-in.
  readonly givenName?: string;
};

export type AppleSignIn = {
  readonly isAvailable: () => Promise<boolean>;
  readonly signIn: () => Promise<Result<AppleCredential, AppleSignInError>>;
  // Apple's own button, which its guidelines require.
  readonly Button: ComponentType<{ readonly onPress: () => void }>;
};
