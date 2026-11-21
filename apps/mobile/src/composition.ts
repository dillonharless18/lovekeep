import { DEV_IDENTITY_TOKENS, ok } from "@kin/shared";
import { isRunningInExpoGo } from "expo";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { getCalendars } from "expo-localization";
import { makeHttpKinApi } from "./api/http-kin-api";
import type { Deps } from "./deps";
import { expoExportSharer } from "./household-data/expo-export-sharer";
import { secureSessionStore } from "./session/secure-session-store";
import { expoAppleSignIn } from "./sign-in/expo-apple-sign-in";
import { makeFakeSignIn } from "./sign-in/fake-sign-in";
import type { ProviderSignIn } from "./sign-in/ports";
import { unavailableSignIn } from "./sign-in/unavailable-sign-in";

// In development the API runs on the same computer as the Expo dev server,
// so reuse the address the phone already reached that server on.
const devServerHost = Constants.expoConfig?.hostUri?.split(":")[0];
const apiUrl =
  process.env.EXPO_PUBLIC_API_URL ??
  `http://${devServerHost ?? "localhost"}:3000`;

// Google sign-in is offered only where it can work: a development or
// production build for iOS (the beta's platform) with Kin's Google iOS client
// configured. Expo Go lacks the native module, and requiring the adapter
// there would throw, so it's required only past these checks.
const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const nativeGoogleSignIn = (): ProviderSignIn => {
  if (!googleIosClientId || Platform.OS !== "ios" || isRunningInExpoGo()) {
    return unavailableSignIn;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only outside Expo Go
  const { makeNativeGoogleSignIn } = require("./sign-in/native-google-sign-in") as typeof import("./sign-in/native-google-sign-in");
  return makeNativeGoogleSignIn({ iosClientId: googleIosClientId });
};

// EXPO_PUBLIC_FAKE_SIGN_IN=1 skips Apple and Google and signs in with the
// tokens the all-fakes backend accepts, for simulators and local development.
const signInWith: Deps["signInWith"] =
  process.env.EXPO_PUBLIC_FAKE_SIGN_IN === "1"
    ? {
        apple: makeFakeSignIn("apple", { outcomes: [ok({ identityToken: DEV_IDENTITY_TOKENS.apple })] }),
        google: makeFakeSignIn("google", { outcomes: [ok({ identityToken: DEV_IDENTITY_TOKENS.google })] }),
      }
    : { apple: expoAppleSignIn, google: nativeGoogleSignIn() };

export const deps: Deps = {
  api: makeHttpKinApi(apiUrl),
  signInWith,
  sessionStore: secureSessionStore,
  exportSharer: expoExportSharer,
  deviceTimeZone: () =>
    getCalendars()[0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
};
