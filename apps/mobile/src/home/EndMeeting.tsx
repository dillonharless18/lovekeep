import type { MeetingHeldOn, MeetingId } from "@lovekeep/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { leftBehindNow } from "../recording/left-behind";
import { useRecordingNotes } from "../recording/RecordingNotesProvider";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Surfaces";
import { afterEndAsked, endMeetingQuestion, type EndMeetingProblem } from "./core";
import { endMeeting } from "./end-meeting";

export type EndingAMeeting = { readonly partnerName: string; readonly onOver: (meetingId: MeetingId) => void };

export const EndMeeting = ({
  meetingId,
  partnerName,
  onOver,
  heldOn,
}: EndingAMeeting & { readonly meetingId: MeetingId; readonly heldOn: MeetingHeldOn | undefined }) => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { hasUnsettledRecordingOf } = useRecordingNotes();
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false);
  const [problem, setProblem] = useState<EndMeetingProblem>();

  const recordingOnThisPhone = () => ({ unsettledRecording: hasUnsettledRecordingOf(meetingId), leftBehind: leftBehindNow() });

  const ask = () => {
    setProblem(undefined);
    setAsking(true);
  };

  const end = async () => {
    setEnding(true);
    setProblem(undefined);
    try {
      const after = afterEndAsked(await endMeeting(call, meetingId, recordingOnThisPhone), meetingId);
      if (after?.kind === "over") onOver(after.meetingId);
      if (after?.kind === "not-ended") setProblem(after.problem);
    } finally {
      setEnding(false);
    }
  };

  const question = endMeetingQuestion(heldOn, partnerName);
  if (!asking) return <Button variant="secondary" label={t("home.endMeeting")} onPress={ask} />;
  return (
    <DestructiveQuestion
      asks="end-meeting"
      text={t(question.key, question.values)}
      problem={problem && <Notice tone="error" message={t(problem)} />}
      busy={ending}
      onKeep={() => setAsking(false)}
      onConfirm={end}
    />
  );
};
