import { nextMeeting, type AgendaMeeting, type AgendaView, type MeetingRecurrence, type MemberId } from "@kin/shared";
import type { Meeting } from "../meetings/core";
import { toTopicInbox, topicViewer, type Topic } from "../topics/core";

const agendaMeeting = (
  inProgress: Meeting | undefined,
  recurrence: MeetingRecurrence | undefined,
  now: Date,
): AgendaMeeting => {
  if (inProgress) return { kind: "in-progress", startedAt: inProgress.startedAt.toISOString() };
  const next = recurrence && nextMeeting(recurrence, now);
  if (!recurrence || !next) return { kind: "unscheduled" };
  return { kind: "scheduled", startsAt: next.startsAt, timeZone: recurrence.rule.timeZone };
};

export const buildAgenda = (input: {
  readonly member: MemberId;
  readonly topics: readonly Topic[];
  readonly inProgress: Meeting | undefined;
  readonly recurrence: MeetingRecurrence | undefined;
  readonly now: Date;
}): AgendaView => {
  const { member, topics, inProgress, recurrence, now } = input;
  return {
    meeting: agendaMeeting(inProgress, recurrence, now),
    sections: [
      { kind: "new-topics", topics: toTopicInbox(topics, topicViewer(member, inProgress)).topics },
    ],
  };
};
