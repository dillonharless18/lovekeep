import { err, type IdentityProvider, type Result } from "@kin/shared";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text } from "react-native";
import type { ProviderSignInError } from "../session/core";
import type { ProviderCredential, ProviderSignIn } from "./ports";

const labels = {
  apple: "signIn.withApple",
  google: "signIn.withGoogle",
} as const satisfies Record<IdentityProvider, string>;

type Outcome = Result<ProviderCredential, ProviderSignInError>;

// A provider's sign-in for tests, and for the app's fake sign-in mode against
// the all-fakes backend.
// - `available`: whether this device can use the provider (default true);
//   "check-fails" makes asking the device fail.
// - `outcomes`: the answers to sign-ins, in order, repeating the last one.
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
      return (
        <Pressable accessibilityRole="button" onPress={onPress} style={styles.button}>
          <Text style={styles.label}>{t(labels[provider])}</Text>
        </Pressable>
      );
    },
  };
};

const styles = StyleSheet.create({
  button: {
    width: "100%",
    height: 48,
    borderRadius: 8,
    backgroundColor: "#000",
    alignItems: "center",
    justifyContent: "center",
  },
  label: { color: "#fff", fontSize: 17, fontWeight: "600" },
});
