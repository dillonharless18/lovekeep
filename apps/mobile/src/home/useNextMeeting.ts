import type { MeetingId } from "@lovekeep/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { useFetchAgenda } from "../agenda/useFetchAgenda";
import { useDeps } from "../deps";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
import { meetingsThrownAwayAfter, tellsAgainAfter } from "../recording/notes";
import { useRecordingNotes } from "../recording/RecordingNotesProvider";
import { agendaUntilMeetingIsOver, homeAgendaAfterLoading } from "./core";

export const useNextMeeting = () => {
  const { appForeground, clock } = useDeps();
  const { tellLovekeep, onRecordingThrownAway } = useRecordingNotes();
  const [thrownAway, setThrownAway] = useState<readonly MeetingId[]>([]);
  const [, redraw] = useState({});
  const fetchAgenda = useFetchAgenda();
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
