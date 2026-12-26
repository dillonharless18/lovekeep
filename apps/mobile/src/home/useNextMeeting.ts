import type { MeetingId } from "@lovekeep/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { useDeps } from "../deps";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
import { meetingsThrownAwayAfter, tellsAgainAfter } from "../recording/notes";
import { useRecordingNotes } from "../recording/RecordingNotesProvider";
import { useSession } from "../session/SessionProvider";
import { agendaUntilMeetingIsOver, homeAgendaAfterLoading } from "./core";

export const useNextMeeting = () => {
  const { call } = useSession();
  const { appForeground, clock } = useDeps();
  const { tellLovekeep, onRecordingThrownAway } = useRecordingNotes();
  const [thrownAway, setThrownAway] = useState<readonly MeetingId[]>([]);
  const [, redraw] = useState({});
  const fetchAgenda = useCallback(() => call((api, token) => api.getAgenda(token)), [call]);
  const { shown: loadedAgenda, load: loadAgenda } = useLoadedOnFocus(fetchAgenda, homeAgendaAfterLoading);

  useEffect(
    () =>
      onRecordingThrownAway((recording) => {
        setThrownAway((current) => meetingsThrownAwayAfter(current, recording));
        if (recording.answer && !tellsAgainAfter(recording.answer)) loadAgenda();
      }),
    [loadAgenda, onRecordingThrownAway],
  );
  useRefreshOnReturn(tellLovekeep, "loads");

  useFocusEffect(
    useCallback(
      () =>
        appForeground.onReturn(() => {
          redraw({});
          loadAgenda();
        }),
      [appForeground, loadAgenda],
    ),
  );

  return { agenda: agendaUntilMeetingIsOver(loadedAgenda, thrownAway, clock.now()), loadAgenda, thrownAway };
};
