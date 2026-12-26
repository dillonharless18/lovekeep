import { DEV_IDENTITY_TOKENS, err, ok } from "@lovekeep/shared";
import { isRunningInExpoGo, uuid } from "expo";
import Constants from "expo-constants";
import { AppState, Platform, Share } from "react-native";
import { getCalendars } from "expo-localization";
import { makeHttpLovekeepApi } from "./api/http-lovekeep-api";
import type { Deps } from "./deps";
import { apiUrlFrom, canLoadPushRegistration, nativeGoogleSignInClientId, timeZoneFrom } from "./platform/core";
import { makeReactNativeAppForeground } from "./foreground/react-native-app-foreground";
import { expoExportSharer } from "./household-data/expo-export-sharer";
import { makeReactNativeJoinCodeSharer } from "./household-invites/react-native-join-code-sharer";
import { securePhoneIdStore } from "./phone/secure-phone-id-store";
import { makeThisPhone } from "./phone/this-phone";
import type { LastNotificationTap, PushRegistration } from "./push/ports";
import { clearRecordingLeftovers, useExpoAudioRecorder } from "./recording/expo-audio-recorder";
import { makeExpoRecordingUploader } from "./recording/expo-recording-uploader";
import { secureRecordingNotesStore } from "./recording/secure-recording-notes-store";
import { secureSessionStore } from "./session/secure-session-store";
import { expoAppleSignIn } from "./sign-in/expo-apple-sign-in";
import { makeFakeSignIn } from "./sign-in/fake-sign-in";
import type { ProviderSignIn } from "./sign-in/ports";
import { unavailableSignIn } from "./sign-in/unavailable-sign-in";

const platform = { os: Platform.OS, inExpoGo: isRunningInExpoGo() };
const apiUrl = apiUrlFrom(process.env.EXPO_PUBLIC_API_URL, Constants.expoConfig?.hostUri);

const nativeGoogleSignIn = (): ProviderSignIn => {
  const iosClientId = nativeGoogleSignInClientId(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID, platform);
  if (!iosClientId) return unavailableSignIn;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only outside Expo Go
  const { makeNativeGoogleSignIn } = require("./sign-in/native-google-sign-in") as typeof import("./sign-in/native-google-sign-in");
  return makeNativeGoogleSignIn({ iosClientId });
};

const pushRegistration = (): PushRegistration => {
  if (!canLoadPushRegistration(platform)) {
    const unavailable = async () => err("unavailable");
    return { deviceToken: unavailable, tokenWithoutAsking: unavailable };
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only where push works
  const { expoPushRegistration } = require("./push/expo-push-registration") as typeof import("./push/expo-push-registration");
  return expoPushRegistration;
};

const lastNotificationTap = (): LastNotificationTap => {
  if (!canLoadPushRegistration(platform)) return () => undefined;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only where push works
  const { useExpoLastNotificationTap } = require("./push/expo-notification-taps") as typeof import("./push/expo-notification-taps");
  return useExpoLastNotificationTap;
};

const signInWith: Deps["signInWith"] =
  process.env.EXPO_PUBLIC_FAKE_SIGN_IN === "1"
    ? {
        apple: makeFakeSignIn("apple", { outcomes: [ok({ identityToken: DEV_IDENTITY_TOKENS.apple })] }),
        google: makeFakeSignIn("google", { outcomes: [ok({ identityToken: DEV_IDENTITY_TOKENS.google })] }),
      }
    : { apple: expoAppleSignIn, google: nativeGoogleSignIn() };

const thisPhone = makeThisPhone(securePhoneIdStore, uuid.v4);

export const deps: Deps = {
  api: makeHttpLovekeepApi(apiUrl, thisPhone.id),
  thisPhone,
  signInWith,
  sessionStore: secureSessionStore,
  exportSharer: expoExportSharer,
  joinCodeSharer: makeReactNativeJoinCodeSharer(Share),
  pushRegistration: pushRegistration(),
  useLastNotificationTap: lastNotificationTap(),
  deviceTimeZone: () => timeZoneFrom(getCalendars(), () => Intl.DateTimeFormat().resolvedOptions().timeZone),
  clock: { now: () => new Date() },
  appForeground: makeReactNativeAppForeground(AppState),
  recordingLeftovers: { clearLeftovers: clearRecordingLeftovers },
  useAudioRecorder: useExpoAudioRecorder,
  recordingUploader: makeExpoRecordingUploader({ development: __DEV__ }),
  recordingNotesStore: secureRecordingNotesStore,
};
