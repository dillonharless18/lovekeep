import { z } from "zod";
import { TimeZone } from "./meeting-schedule";
import { TopicView } from "./topics";

export const AgendaMeeting = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("in-progress"), startedAt: z.iso.datetime() }),
  z.object({ kind: z.literal("scheduled"), startsAt: z.iso.datetime(), timeZone: TimeZone }),
  z.object({ kind: z.literal("unscheduled") }),
]);
export type AgendaMeeting = z.infer<typeof AgendaMeeting>;

export const AgendaSection = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("new-topics"), topics: z.array(TopicView).readonly() }),
]);
export type AgendaSection = z.infer<typeof AgendaSection>;

export const AgendaView = z.object({
  meeting: AgendaMeeting,
  sections: z.array(AgendaSection).readonly(),
});
export type AgendaView = z.infer<typeof AgendaView>;

export type AgendaErrors = {
  readonly preview: "household-not-set-up";
};
