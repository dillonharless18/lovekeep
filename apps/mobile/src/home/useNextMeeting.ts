import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useDeps } from "../deps";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import { useSession } from "../session/SessionProvider";
import { agendaUntilMeetingIsOver, homeAgendaAfterLoading } from "./core";

export const useNextMeeting = () => {
  const { call } = useSession();
  const { appForeground, clock } = useDeps();
  const [, redraw] = useState({});
  const fetchAgenda = useCallback(() => call((api, token) => api.getAgenda(token)), [call]);
  const { shown: loadedAgenda, load: loadAgenda } = useLoadedOnFocus(fetchAgenda, homeAgendaAfterLoading);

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

  return { agenda: agendaUntilMeetingIsOver(loadedAgenda, clock.now()), loadAgenda };
};
