import { z } from "zod";
import { MeetingId } from "./meetings";

export const ReminderId = z.uuid().brand<"ReminderId">();
export type ReminderId = z.infer<typeof ReminderId>;

export const PushOpens = z.discriminatedUnion("kind", [z.object({ kind: z.literal("summary"), meetingId: MeetingId })]);
export type PushOpens = z.infer<typeof PushOpens>;

export const PushData = z.object({ opens: PushOpens });
