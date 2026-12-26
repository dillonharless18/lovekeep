import { err, ok, type IdentityProvider, type Result } from "@lovekeep/shared";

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
  if (!availability.apple) return { kind: "none" };
  const providers = DISPLAY_ORDER.filter((provider) => availability[provider]);
  return { kind: "offer", providers };
};

export type ProviderCredential = {
  readonly identityToken: string;
  readonly givenName?: string;
};

export const credentialFrom = (
  identityToken: string | null | undefined,
  givenName: string | null | undefined,
): Result<ProviderCredential, "failed"> => {
  if (!identityToken) return err("failed");
  return ok({ identityToken, ...(givenName ? { givenName } : {}) });
};
