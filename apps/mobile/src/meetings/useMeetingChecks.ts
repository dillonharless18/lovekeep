import type { MeetingId } from "@kin/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useSession } from "../session/SessionProvider";
import {
  checksAfter,
  checksStartedAgain,
  checkWaitMs,
  meetingToCheck,
  NO_CHECKS_YET,
  type CheckAnswer,
  type RecordedMeeting,
} from "./core";

export const useMeetingChecks = (
  meetings: readonly RecordedMeeting[],
  onChecked: (checked: MeetingId, answer: CheckAnswer) => void,
) => {
  const { call } = useSession();
  const [checks, setChecks] = useState(NO_CHECKS_YET);
  const checkNext = meetingToCheck(meetings, checks);

  const startChecksAgain = useCallback(() => setChecks(checksStartedAgain), []);

  useFocusEffect(startChecksAgain);

  useFocusEffect(
    useCallback(() => {
      if (!checkNext) return;
      let stillWanted = true;
      const waiting = setTimeout(async () => {
        const answer = await call((api, token) => api.getMeeting(token, checkNext.id));
        if (!stillWanted) return;
        onChecked(checkNext.id, answer);
        setChecks(checksAfter(checks, checkNext, answer));
      }, checkWaitMs(checks));
      return () => {
        stillWanted = false;
        clearTimeout(waiting);
      };
    }, [call, checkNext, checks, onChecked]),
  );

  return { startChecksAgain };
};
