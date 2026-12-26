import type { MeetingId } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Surfaces";
import { afterEndAsked, type EndMeetingProblem } from "./core";

export type EndingAMeeting = { readonly partnerName: string; readonly onOver: (meetingId: MeetingId) => void };

export const EndMeeting = ({
  meetingId,
  partnerName,
  onOver,
  heldOnYourOtherPhone = false,
}: EndingAMeeting & { readonly meetingId: MeetingId; readonly heldOnYourOtherPhone?: boolean }) => {
  const { t } = useTranslation();
  const { call } = useSession();
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false);
  const [problem, setProblem] = useState<EndMeetingProblem>();

  const ask = () => {
    setProblem(undefined);
    setAsking(true);
  };

  const end = async () => {
    setEnding(true);
    setProblem(undefined);
    try {
      const after = afterEndAsked(await call((api, token) => api.endMeeting(token, meetingId)), meetingId);
      if (after?.kind === "over") onOver(after.meetingId);
      if (after?.kind === "not-ended") setProblem(after.problem);
    } finally {
      setEnding(false);
    }
  };

  if (!asking) return <Button variant="secondary" label={t("home.endMeeting")} onPress={ask} />;
  return (
    <DestructiveQuestion
      asks="end-meeting"
      text={heldOnYourOtherPhone ? t("home.endMeetingQuestionOtherPhone") : t("home.endMeetingQuestion", { partner: partnerName })}
      problem={problem && <Notice tone="error" message={t(problem)} />}
      busy={ending}
      onKeep={() => setAsking(false)}
      onConfirm={end}
    />
  );
};
