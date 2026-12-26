import { z } from "zod";

export const PhoneId = z.uuid().toLowerCase().brand<"PhoneId">();
export type PhoneId = z.infer<typeof PhoneId>;

export const PHONE_ID_HEADER = "lovekeep-phone-id";
