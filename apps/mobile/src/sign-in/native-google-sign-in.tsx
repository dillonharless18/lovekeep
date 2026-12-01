import { err, ok } from "@kin/shared";
import {
  GoogleSignin,
  GoogleSigninButton,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from "@react-native-google-signin/google-signin";
import { useTheme } from "../ui/ThemeProvider";
import type { ThemeScheme } from "../ui/tokens";
import type { ProviderSignIn } from "./ports";
import { providerButtonSize } from "./provider-button";

// ID tokens carry this client ID as their audience, so the API's
// GOOGLE_AUDIENCES must list it.
export type GoogleClient = {
  readonly iosClientId: string;
};

const buttonColours = {
  light: GoogleSigninButton.Color.Dark,
  dark: GoogleSigninButton.Color.Light,
} as const satisfies Record<ThemeScheme, string>;

// Importing this file in Expo Go throws, because Expo Go doesn't include
// Google's native module.
export const makeNativeGoogleSignIn = (client: GoogleClient): ProviderSignIn => {
  GoogleSignin.configure({ iosClientId: client.iosClientId });

  return {
    isAvailable: async () => true,

    signIn: async () => {
      try {
        const response = await GoogleSignin.signIn();
        if (!isSuccessResponse(response)) return err("cancelled");
        const { idToken, user } = response.data;
        if (!idToken) return err("failed");
        return ok({
          identityToken: idToken,
          ...(user.givenName ? { givenName: user.givenName } : {}),
        });
      } catch (error) {
        const cancelled = isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED;
        return err(cancelled ? "cancelled" : "failed");
      }
    },

    Button: ({ onPress }) => {
      const { scheme } = useTheme();
      return (
        <GoogleSigninButton
          size={GoogleSigninButton.Size.Wide}
          color={buttonColours[scheme]}
          style={providerButtonSize}
          onPress={onPress}
        />
      );
    },
  };
};
