import { z } from "zod";

export const DeviceToken = z
  .string()
  .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,256}\]$/)
  .brand<"DeviceToken">();
export type DeviceToken = z.infer<typeof DeviceToken>;
