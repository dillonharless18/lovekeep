import {
  formatDateTime,
  type AgendaErrors,
  type AgendaMeeting,
  type AgendaView,
  type Language,
  type Result,
  type TopicView,
} from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type LoadAgendaError = AgendaErrors["preview"] | RequestFailure;

export type AgendaScreen =
  | { readonly kind: "loading" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "loaded"; readonly agenda: AgendaView };

export const screenAfterLoading = (
  result: Result<AgendaView, LoadAgendaError>,
): AgendaScreen | undefined => {
  if (result.ok) return { kind: "loaded", agenda: result.value };
  switch (result.error) {
    case "unreachable":
      return { kind: "unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};

export type AgendaMeetingLine = {
  readonly key: "agenda.scheduled" | "agenda.inProgress" | "agenda.unscheduled";
  readonly values?: { readonly when: string };
};

export const agendaMeetingLine = (meeting: AgendaMeeting, language: Language): AgendaMeetingLine => {
  switch (meeting.kind) {
    case "scheduled":
      return {
        key: "agenda.scheduled",
        values: { when: formatDateTime(new Date(meeting.startsAt), { language, timeZone: meeting.timeZone }) },
      };
    case "in-progress":
      return { key: "agenda.inProgress" };
    case "unscheduled":
      return { key: "agenda.unscheduled" };
  }
};

export const privateTopicsHint = (agenda: AgendaView): "agenda.privateHintBefore" | "agenda.privateHintDuring" =>
  agenda.meeting.kind === "in-progress" ? "agenda.privateHintDuring" : "agenda.privateHintBefore";

export const newTopicsIn = (agenda: AgendaView): readonly TopicView[] =>
  agenda.sections.flatMap((section) => (section.kind === "new-topics" ? section.topics : []));
