import type { MeetingId } from "@lovekeep/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { leftBehindNow } from "../recording/left-behind";
import { lookAtTheMeeting } from "../recording/look-at-the-meeting";
import { useRecordingNotes } from "../recording/RecordingNotesProvider";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Surfaces";
import { afterEndAsked, endMeetingQuestion, type EndMeetingProblem, type MeetingToEnd } from "./core";
import { endMeeting } from "./end-meeting";

export type EndingAMeeting = { readonly partnerName: string; readonly onOver: (meetingId: MeetingId) => void };

export const EndMeeting = ({
  partnerName,
  onOver,
  ...meeting
}: EndingAMeeting & MeetingToEnd) => {
  const { meetingId } = meeting;
  const { t } = useTranslation();
  const { call } = useSession();
  const notes = useRecordingNotes();
  const look = () => lookAtTheMeeting(call, notes, meetingId);
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false);
  const [problem, setProblem] = useState<EndMeetingProblem>();

  const recordingOnThisPhone = () => ({ unsettledRecording: notes.hasUnsettledRecordingOf(meetingId), leftBehind: leftBehindNow() });

  const ask = () => {
    setProblem(undefined);
    setAsking(true);
  };

  const end = async () => {
    setEnding(true);
    setProblem(undefined);
    try {
      const after = afterEndAsked(await endMeeting({ call, look }, meetingId, recordingOnThisPhone), meeting);
      if (after?.kind === "over") onOver(after.meetingId);
      if (after?.kind === "not-ended") setProblem(after.problem);
    } finally {
      setEnding(false);
    }
  };

  const question = endMeetingQuestion(meeting, partnerName);
  if (!asking) return <Button variant="secondary" label={t("home.endMeeting")} onPress={ask} />;
  return (
    <DestructiveQuestion
      asks="end-meeting"
      text={t(question.key, question.values)}
      more={question.more && t(question.more)}
      problem={problem && <Notice tone="error" message={t(problem)} />}
      busy={ending}
      onKeep={() => setAsking(false)}
      onConfirm={end}
    />
  );
};
