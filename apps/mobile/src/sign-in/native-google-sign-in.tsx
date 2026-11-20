import { err, ok } from "@kin/shared";
import {
  GoogleSignin,
  GoogleSigninButton,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from "@react-native-google-signin/google-signin";
import { StyleSheet } from "react-native";
import type { ProviderSignIn } from "./ports";

// Kin's Google OAuth clients. The API accepts ID tokens whose audience is one
// of these (GOOGLE_AUDIENCES).
export type GoogleClient = {
  readonly iosClientId: string;
  readonly webClientId?: string;
};

// Sign in with Google through Google's native SDK. It needs a development or
// production build: importing this file in Expo Go throws, because Expo Go
// doesn't include the native module, so the composition root only requires it
// outside Expo Go.
export const makeNativeGoogleSignIn = (client: GoogleClient): ProviderSignIn => {
  GoogleSignin.configure({
    iosClientId: client.iosClientId,
    ...(client.webClientId ? { webClientId: client.webClientId } : {}),
  });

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

    Button: ({ onPress }) => (
      <GoogleSigninButton
        size={GoogleSigninButton.Size.Wide}
        color={GoogleSigninButton.Color.Dark}
        style={styles.button}
        onPress={onPress}
      />
    ),
  };
};

const styles = StyleSheet.create({
  // The same size as Apple's button, so neither is more prominent.
  button: { width: "100%", height: 48 },
});
