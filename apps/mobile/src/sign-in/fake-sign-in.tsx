import { type IdentityProvider, type Result } from "@kin/shared";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text } from "react-native";
import type { ProviderSignInError } from "../session/core";
import type { ProviderCredential, ProviderSignIn } from "./ports";

const labels = {
  apple: "signIn.withApple",
  google: "signIn.withGoogle",
} as const satisfies Record<IdentityProvider, string>;

// Answers sign-ins with the given outcomes in order, repeating the last one.
// Tests use it, and so does the app's fake sign-in mode against the all-fakes
// backend.
export const makeFakeSignIn = (
  provider: IdentityProvider,
  first: Result<ProviderCredential, ProviderSignInError>,
  ...later: Result<ProviderCredential, ProviderSignInError>[]
): ProviderSignIn => {
  const outcomes = [first, ...later];
  let attempts = 0;
  return {
    isAvailable: async () => true,
    signIn: async () => outcomes[Math.min(attempts++, outcomes.length - 1)] ?? first,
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
