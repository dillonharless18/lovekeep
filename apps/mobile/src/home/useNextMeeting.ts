import { useCallback } from "react";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import { useSession } from "../session/SessionProvider";
import { homeAgendaAfterLoading } from "./core";

export const useNextMeeting = () => {
  const { call } = useSession();
  const fetchAgenda = useCallback(() => call((api, token) => api.getAgenda(token)), [call]);
  const { shown: agenda, load: loadAgenda } = useLoadedOnFocus(fetchAgenda, homeAgendaAfterLoading);
  return { agenda, loadAgenda };
};
