import {
  formatDateTime,
  formatWeekdayAndDay,
  type AgendaErrors,
  type AgendaMeeting,
  type AgendaView,
  type Language,
  type Result,
  type TopicView,
  type UpcomingImportantDate,
} from "@lovekeep/shared";
import type { Translate } from "../i18n";
import { heldElsewhereIn, heldElsewhereLine, type HeldElsewhereLine } from "../meetings/held-elsewhere";
import type { RequestFailure } from "../session/core";

export type LoadAgendaError = AgendaErrors["preview"] | RequestFailure;

export type AgendaScreen =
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

export const agendaOnReturn = <Current extends { readonly kind: string }>(
  current: Current,
  loadedAgain: AgendaScreen | undefined,
): Current | AgendaScreen => (loadedAgain?.kind === "loaded" ? loadedAgain : current);

export type AgendaMeetingLine =
  | HeldElsewhereLine
  | {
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
    case "in-progress": {
      const held = heldElsewhereIn(meeting);
      return held ? heldElsewhereLine(held) : { key: "agenda.inProgress" };
    }
    case "unscheduled":
      return { key: "agenda.unscheduled" };
  }
};

const meetingInProgress = (agenda: AgendaView) => agenda.meeting.kind === "in-progress";

const consentGiven = ({ meeting }: AgendaView) => meeting.kind === "in-progress" && meeting.consented;

export const agendaTitle = (agenda: AgendaView): "agenda.title" | "agenda.titleDuringMeeting" =>
  meetingInProgress(agenda) ? "agenda.titleDuringMeeting" : "agenda.title";

export const topicsToPreview = (agenda: AgendaView): readonly TopicView[] =>
  agenda.sections
    .flatMap((section) => (section.kind === "new-topics" ? section.topics : []))
    .filter((topic) => !topic.private || consentGiven(agenda));

export const privateTopicsHint = (agenda: AgendaView): "agenda.privateHintBefore" | undefined =>
  consentGiven(agenda) ? undefined : "agenda.privateHintBefore";

export const importantDatesComingUp = (agenda: AgendaView): readonly UpcomingImportantDate[] =>
  agenda.sections.flatMap((section) => (section.kind === "important-dates" ? section.importantDates : []));

export const whenItComesUp = ({ importantDate, on }: UpcomingImportantDate, language: Language, t: Translate) =>
  t("agenda.importantDateOn", {
    kind: t(`importantDates.kinds.${importantDate.kind}`),
    day: formatWeekdayAndDay(on, language),
  });
