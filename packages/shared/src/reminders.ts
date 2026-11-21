import { z } from "zod";

export const ReminderId = z.uuid().brand<"ReminderId">();
export type ReminderId = z.infer<typeof ReminderId>;
