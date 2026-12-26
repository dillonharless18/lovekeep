import { z } from "zod";
import { ImportantDateView } from "./important-dates";
import { LocalDate } from "./meeting-schedule";
import { MeetingHeldOn, MeetingId } from "./meetings";
import { TimeZone } from "./time-zones";
import { TopicView } from "./topics";

export const AgendaMeeting = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("in-progress"),
    meetingId: MeetingId,
    startedAt: z.iso.datetime(),
    consented: z.boolean(),
    heldOn: MeetingHeldOn.optional(),
  }),
  z.object({ kind: z.literal("scheduled"), startsAt: z.iso.datetime(), timeZone: TimeZone }),
  z.object({ kind: z.literal("unscheduled") }),
]);
export type AgendaMeeting = z.infer<typeof AgendaMeeting>;

export const UpcomingImportantDate = z.object({ importantDate: ImportantDateView, on: LocalDate });
export type UpcomingImportantDate = z.infer<typeof UpcomingImportantDate>;

export const AgendaSection = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("new-topics"), topics: z.array(TopicView).readonly() }),
  z.object({ kind: z.literal("important-dates"), importantDates: z.array(UpcomingImportantDate).readonly() }),
]);
export type AgendaSection = z.infer<typeof AgendaSection>;

export const AgendaView = z.object({
  meeting: AgendaMeeting,
  sections: z.array(AgendaSection).readonly(),
});
export type AgendaView = z.infer<typeof AgendaView>;

const isOfLaterKind = (knownKinds: readonly string[]) => (value: unknown) =>
  typeof value === "object" &&
  value !== null &&
  "kind" in value &&
  typeof value.kind === "string" &&
  !knownKinds.includes(value.kind);

const isSectionOfLaterKind = isOfLaterKind(AgendaSection.options.map((option) => option.shape.kind.value));
const isMeetingOfLaterKind = isOfLaterKind(AgendaMeeting.options.map((option) => option.shape.kind.value));

export const AgendaViewWithLaterSections = z.object({
  meeting: z
    .unknown()
    .transform((meeting) => (isMeetingOfLaterKind(meeting) ? { kind: "unscheduled" } : meeting))
    .pipe(AgendaMeeting),
  sections: z
    .array(z.unknown())
    .transform((sections) => sections.filter((section) => !isSectionOfLaterKind(section)))
    .pipe(z.array(AgendaSection))
    .readonly(),
});

export type AgendaErrors = {
  readonly preview: "household-not-set-up";
};
