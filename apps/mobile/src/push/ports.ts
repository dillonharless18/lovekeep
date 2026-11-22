import type { DeviceToken, Result } from "@kin/shared";
import type { PushRegistrationFailure } from "./core";

export type PushRegistration = {
  readonly deviceToken: (remindersChannelName: string) => Promise<Result<DeviceToken, PushRegistrationFailure>>;
  readonly tokenWithoutAsking: () => Promise<Result<DeviceToken, PushRegistrationFailure>>;
};
