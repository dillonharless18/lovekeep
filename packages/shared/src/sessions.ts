import { z } from "zod";

// Google joins in ticket 03.
export const IdentityProvider = z.enum(["apple"]);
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

// The identity token the all-fakes backend accepts, so the whole sign-in flow
// runs locally without Apple. The app sends it only in its fake sign-in mode.
export const DEV_IDENTITY_TOKEN = "dev-identity-token";
