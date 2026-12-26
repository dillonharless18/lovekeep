import type { DeviceToken, Result } from "@lovekeep/shared";
import type { PushRegistrationFailure } from "./core";

export type PushRegistration = {
  readonly deviceToken: (remindersChannelName: string) => Promise<Result<DeviceToken, PushRegistrationFailure>>;
  readonly tokenWithoutAsking: () => Promise<Result<DeviceToken, PushRegistrationFailure>>;
};

export type NotificationTap = { readonly id: string; readonly data: unknown };

export type LastNotificationTap = () => NotificationTap | undefined;
