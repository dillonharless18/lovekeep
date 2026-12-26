import { err, type IdentityProvider, type Result } from "@lovekeep/shared";
import { useTranslation } from "react-i18next";
import type { ProviderSignInError } from "../session/core";
import { Button } from "../ui/Button";
import type { ProviderCredential } from "./core";
import type { ProviderSignIn } from "./ports";

const labels = {
  apple: "signIn.withApple",
  google: "signIn.withGoogle",
} as const satisfies Record<IdentityProvider, string>;

type Outcome = Result<ProviderCredential, ProviderSignInError>;

export const makeFakeSignIn = (
  provider: IdentityProvider,
  options: {
    readonly available?: boolean | "check-fails";
    readonly outcomes?: readonly [Outcome, ...Outcome[]];
  } = {},
): ProviderSignIn => {
  const { available = true, outcomes = [err("failed")] } = options;
  let attempts = 0;
  return {
    isAvailable: async () => {
      if (available === "check-fails") throw new Error(`${provider} availability check failed`);
      return available;
    },
    signIn: async () => outcomes[Math.min(attempts++, outcomes.length - 1)] ?? outcomes[0],
    Button: ({ onPress }) => {
      const { t } = useTranslation();
      return <Button label={t(labels[provider])} onPress={onPress} />;
    },
  };
};
