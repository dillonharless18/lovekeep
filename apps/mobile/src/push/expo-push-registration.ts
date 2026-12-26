import { DeviceToken, err, ok, type Result } from "@lovekeep/shared";
import {
  AndroidImportance,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  IosAuthorizationStatus,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  type NotificationPermissionsStatus,
} from "expo-notifications";
import { Platform } from "react-native";
import type { PushRegistrationFailure } from "./core";
import type { PushRegistration } from "./ports";

const REMINDERS_CHANNEL = "reminders";

const allowsNotifications = (status: NotificationPermissionsStatus) =>
  status.granted || status.ios?.status === IosAuthorizationStatus.PROVISIONAL;

const expoPushToken = async (): Promise<Result<DeviceToken, PushRegistrationFailure>> => {
  const token = DeviceToken.safeParse((await getExpoPushTokenAsync()).data);
  return token.success ? ok(token.data) : err("unavailable");
};

export const expoPushRegistration: PushRegistration = {
  deviceToken: async (remindersChannelName) => {
    try {
      // Android 13 shows no permission prompt until the app has a channel, and
      // Expo needs it before handing out a token:
      // https://docs.expo.dev/versions/v58.0.0/sdk/notifications/
      if (Platform.OS === "android") {
        await setNotificationChannelAsync(REMINDERS_CHANNEL, {
          name: remindersChannelName,
          importance: AndroidImportance.DEFAULT,
        });
      }
      const current = await getPermissionsAsync();
      const permission =
        allowsNotifications(current) || !current.canAskAgain ? current : await requestPermissionsAsync();
      return allowsNotifications(permission) ? await expoPushToken() : err("not-allowed");
    } catch {
      return err("unavailable");
    }
  },

  // Whatever the permission, so sign-out still unregisters a phone whose notifications were turned off; it never prompts.
  tokenWithoutAsking: async () => {
    try {
      return await expoPushToken();
    } catch {
      return err("unavailable");
    }
  },
};
