import type { Result } from "@lovekeep/shared";
import type { ComponentType } from "react";
import type { ProviderSignInError } from "../session/core";
import type { ProviderCredential } from "./core";

export type ProviderSignIn = {
  readonly isAvailable: () => Promise<boolean>;
  readonly signIn: () => Promise<Result<ProviderCredential, ProviderSignInError>>;
  readonly Button: ComponentType<{ readonly onPress: () => void }>;
};
