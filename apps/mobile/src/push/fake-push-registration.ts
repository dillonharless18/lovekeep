import { DeviceToken, err, ok } from "@lovekeep/shared";
import type { PushRegistrationFailure } from "./core";
import type { PushRegistration } from "./ports";

export const FAKE_DEVICE_TOKEN = DeviceToken.parse("ExponentPushToken[fake-device]");

export const makeFakePushRegistration = (
  options: {
    readonly refuse?: PushRegistrationFailure;
    readonly issued?: Promise<void>;
    readonly unavailableAtSignOut?: boolean;
  } = {},
): PushRegistration => {
  const answer = async () => (options.refuse ? err(options.refuse) : ok(FAKE_DEVICE_TOKEN));
  const atSignOut = async () => (options.unavailableAtSignOut ? err("unavailable" as const) : ok(FAKE_DEVICE_TOKEN));
  return { deviceToken: async () => options.issued?.then(answer) ?? answer(), tokenWithoutAsking: atSignOut };
};
