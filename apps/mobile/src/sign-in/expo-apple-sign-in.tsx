import { err, ok } from "@kin/shared";
import * as AppleAuthentication from "expo-apple-authentication";
import { StyleSheet } from "react-native";
import type { ProviderSignIn } from "./ports";

const isCancellation = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ERR_REQUEST_CANCELED";

export const expoAppleSignIn: ProviderSignIn = {
  isAvailable: () => AppleAuthentication.isAvailableAsync(),

  signIn: async () => {
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME],
      });
      if (!credential.identityToken) return err("failed");
      const givenName = credential.fullName?.givenName;
      return ok({
        identityToken: credential.identityToken,
        ...(givenName ? { givenName } : {}),
      });
    } catch (error) {
      return err(isCancellation(error) ? "cancelled" : "failed");
    }
  },

  Button: ({ onPress }) => (
    <AppleAuthentication.AppleAuthenticationButton
      buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
      buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
      cornerRadius={8}
      style={styles.button}
      onPress={onPress}
    />
  ),
};

const styles = StyleSheet.create({
  // Apple's button doesn't render without an explicit size.
  button: { width: "100%", height: 48 },
});
