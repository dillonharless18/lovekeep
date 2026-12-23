import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useDeps } from "../deps";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import { useSession } from "../session/SessionProvider";
import { homeAgendaAfterLoading } from "./core";

export const useNextMeeting = () => {
  const { call } = useSession();
  const { appForeground } = useDeps();
  const [, redraw] = useState({});
  const fetchAgenda = useCallback(() => call((api, token) => api.getAgenda(token)), [call]);
  const { shown: agenda, load: loadAgenda } = useLoadedOnFocus(fetchAgenda, homeAgendaAfterLoading);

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

  return { agenda, loadAgenda };
};
