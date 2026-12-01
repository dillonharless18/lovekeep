import { err, ok } from "@kin/shared";
import * as AppleAuthentication from "expo-apple-authentication";
import { useTheme } from "../ui/ThemeProvider";
import type { ThemeScheme } from "../ui/tokens";
import type { ProviderSignIn } from "./ports";
import { providerButtonSize } from "./provider-button";

const isCancellation = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ERR_REQUEST_CANCELED";

// Apple's Human Interface Guidelines ask for the white button on dark backgrounds.
const buttonStyles = {
  light: AppleAuthentication.AppleAuthenticationButtonStyle.BLACK,
  dark: AppleAuthentication.AppleAuthenticationButtonStyle.WHITE,
} as const satisfies Record<ThemeScheme, AppleAuthentication.AppleAuthenticationButtonStyle>;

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

  Button: ({ onPress }) => {
    const { scheme } = useTheme();
    return (
      <AppleAuthentication.AppleAuthenticationButton
        buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
        buttonStyle={buttonStyles[scheme]}
        cornerRadius={providerButtonSize.height / 2}
        style={providerButtonSize}
        onPress={onPress}
      />
    );
  },
};
