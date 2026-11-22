import { z } from "zod";

export const DeviceToken = z
  .string()
  .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,256}\]$/)
  .brand<"DeviceToken">();
export type DeviceToken = z.infer<typeof DeviceToken>;

export const DeviceRegistration = z.object({ token: DeviceToken });
export type DeviceRegistration = z.infer<typeof DeviceRegistration>;

export const MAX_DEVICE_TOKENS_PER_MEMBER = 10;

export type DeviceErrors = {
  readonly register: "household-not-set-up";
  readonly unregister: "household-not-set-up";
};
