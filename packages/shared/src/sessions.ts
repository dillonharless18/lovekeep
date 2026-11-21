import { z } from "zod";

export const IdentityProvider = z.enum(["apple", "google"]);
export type IdentityProvider = z.infer<typeof IdentityProvider>;

export const SignInRequest = z.object({
  provider: IdentityProvider,
  identityToken: z.string().min(1),
});
export type SignInRequest = z.infer<typeof SignInRequest>;

export const SignInResponse = z.object({
  sessionToken: z.string().min(1),
});
export type SignInResponse = z.infer<typeof SignInResponse>;

// The identity tokens the all-fakes backend accepts, one per provider, so the
// whole sign-in flow runs locally without Apple or Google. The app sends them
// only in its fake sign-in mode.
export const DEV_IDENTITY_TOKENS: Readonly<Record<IdentityProvider, string>> = {
  apple: "dev-apple-identity-token",
  google: "dev-google-identity-token",
};
