import { err } from "@kin/shared";
import type { ProviderSignIn } from "./ports";

// A provider this build can't offer, such as Google in Expo Go or before a
// Google client is configured. The sign-in screen leaves its button out.
export const unavailableSignIn: ProviderSignIn = {
  isAvailable: async () => false,
  signIn: async () => err("failed"),
  Button: () => null,
};
