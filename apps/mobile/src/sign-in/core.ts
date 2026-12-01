import { err, ok, type IdentityProvider, type Result } from "@kin/shared";
import type { ProviderCredential } from "./ports";

// Apple comes first: Apple's guidelines ask that its button be no less
// prominent than other sign-in buttons.
const DISPLAY_ORDER: readonly IdentityProvider[] = ["apple", "google"];

export type SignInOffer =
  | { readonly kind: "checking" }
  | { readonly kind: "offer"; readonly providers: readonly IdentityProvider[] }
  | { readonly kind: "none" };

export const providersToOffer = (
  availability: Readonly<Partial<Record<IdentityProvider, boolean>>>,
): SignInOffer => {
  if (DISPLAY_ORDER.some((provider) => availability[provider] === undefined)) {
    return { kind: "checking" };
  }
  // App Store guideline 4.8 asks for Sign in with Apple wherever Google is
  // offered, so without Apple there's no Google either.
  if (!availability.apple) return { kind: "none" };
  const providers = DISPLAY_ORDER.filter((provider) => availability[provider]);
  return { kind: "offer", providers };
};

export const credentialFrom = (
  identityToken: string | null | undefined,
  givenName: string | null | undefined,
): Result<ProviderCredential, "failed"> => {
  if (!identityToken) return err("failed");
  return ok({ identityToken, ...(givenName ? { givenName } : {}) });
};
