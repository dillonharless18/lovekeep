import { type Result } from "@kin/shared";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text } from "react-native";
import type { AppleCredential, AppleSignIn } from "./ports";

// Answers every sign-in with the given outcome. Tests use it, and so does the
// app's fake sign-in mode against the all-fakes backend.
export const makeFakeAppleSignIn = (
  outcome: Result<AppleCredential, "cancelled" | "failed">,
): AppleSignIn => ({
  isAvailable: async () => true,
  signIn: async () => outcome,
  Button: ({ onPress }) => {
    const { t } = useTranslation();
    return (
      <Pressable accessibilityRole="button" onPress={onPress} style={styles.button}>
        <Text style={styles.label}>{t("signIn.withApple")}</Text>
      </Pressable>
    );
  },
});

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
