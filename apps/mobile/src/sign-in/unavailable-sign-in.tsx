import { err } from "@lovekeep/shared";
import type { ProviderSignIn } from "./ports";

export const unavailableSignIn: ProviderSignIn = {
  isAvailable: async () => false,
  signIn: async () => err("failed"),
  Button: () => null,
};
