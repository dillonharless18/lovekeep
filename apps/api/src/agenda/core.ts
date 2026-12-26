import {
  nextMeeting,
  todayFor,
  upcomingImportantDates,
  type AgendaMeeting,
  type AgendaView,
  type MeetingRecurrence,
  type MemberId,
  type TimeZone,
} from "@kin/shared";
import { toImportantDateView, type ImportantDate } from "../important-dates/core";
import type { ConsentedMeeting, Meeting } from "../meetings/core";
import { toTopicInbox, topicViewer, type Topic } from "../topics/core";

const agendaMeeting = (
  latestMeeting: Meeting | undefined,
  recurrence: MeetingRecurrence | undefined,
  timeZone: TimeZone,
  now: Date,
): AgendaMeeting => {
  if (latestMeeting?.status === "in-progress") {
    return {
      kind: "in-progress",
      meetingId: latestMeeting.id,
      startedAt: latestMeeting.startedAt.toISOString(),
      consented: latestMeeting.consent !== undefined,
    };
  }
  const next = recurrence && nextMeeting(recurrence, timeZone, now);
  if (!recurrence || !next) return { kind: "unscheduled" };
  return { kind: "scheduled", startsAt: next.startsAt, timeZone };
};

export const buildAgenda = (input: {
  readonly member: MemberId;
  readonly topics: readonly Topic[];
  readonly importantDates: readonly ImportantDate[];
  readonly latestMeeting: Meeting | undefined;
  readonly latestConsentedMeeting: ConsentedMeeting | undefined;
  readonly recurrence: MeetingRecurrence | undefined;
  readonly timeZone: TimeZone;
  readonly now: Date;
}): AgendaView => {
  const { member, topics, importantDates, latestMeeting, latestConsentedMeeting, recurrence, timeZone, now } = input;
  return {
    meeting: agendaMeeting(latestMeeting, recurrence, timeZone, now),
    sections: [
      { kind: "new-topics", topics: toTopicInbox(topics, topicViewer(member, latestConsentedMeeting)).topics },
      {
        kind: "important-dates",
        importantDates: upcomingImportantDates(importantDates, todayFor({ timeZone }, now)).map(
          ({ importantDate, on }) => ({ importantDate: toImportantDateView(importantDate), on }),
        ),
      },
    ],
  };
};
