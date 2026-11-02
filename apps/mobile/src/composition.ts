import { DEV_IDENTITY_TOKENS, ok } from "@kin/shared";
import Constants from "expo-constants";
import { makeHttpKinApi } from "./api/http-kin-api";
import type { Deps } from "./deps";
import { expoExportSharer } from "./household-data/expo-export-sharer";
import { secureSessionStore } from "./session/secure-session-store";
import { expoAppleSignIn } from "./sign-in/expo-apple-sign-in";
import { makeFakeAppleSignIn } from "./sign-in/fake-apple-sign-in";

// In development the API runs on the same computer as the Expo dev server,
// so reuse the address the phone already reached that server on.
const devServerHost = Constants.expoConfig?.hostUri?.split(":")[0];
const apiUrl =
  process.env.EXPO_PUBLIC_API_URL ??
  `http://${devServerHost ?? "localhost"}:3000`;

// EXPO_PUBLIC_FAKE_SIGN_IN=1 skips Apple and signs in with the token the
// all-fakes backend accepts, for simulators and local development.
const appleSignIn =
  process.env.EXPO_PUBLIC_FAKE_SIGN_IN === "1"
    ? makeFakeAppleSignIn(ok({ identityToken: DEV_IDENTITY_TOKENS.apple }))
    : expoAppleSignIn;

export const deps: Deps = {
  api: makeHttpKinApi(apiUrl),
  appleSignIn,
  sessionStore: secureSessionStore,
  exportSharer: expoExportSharer,
};
