import type { IdentityProvider } from "@kin/shared";

// Apple comes first: Apple's guidelines ask that its button be no less
// prominent than other sign-in buttons.
const DISPLAY_ORDER: readonly IdentityProvider[] = ["apple", "google"];

// Which sign-in buttons the screen shows, in order.
export type SignInOffer =
  // Still asking the device which providers it can use.
  | { readonly kind: "checking" }
  | { readonly kind: "offer"; readonly providers: readonly IdentityProvider[] }
  // Nothing can be offered: Apple isn't available, and Google is never
  // offered without it.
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
