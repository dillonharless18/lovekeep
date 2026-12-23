import type { AgendaView, Result } from "@kin/shared";
import { useCallback } from "react";
import type { LoadAgendaError } from "../agenda/core";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import { useSession } from "../session/SessionProvider";
import { homeAgendaAfterLoading } from "./core";

const agendaToShow = (answer: Result<AgendaView, LoadAgendaError>) => {
  const load = homeAgendaAfterLoading(answer);
  return load.kind === "show" ? load.agenda : undefined;
};

export const useNextMeeting = () => {
  const { call } = useSession();
  const fetchAgenda = useCallback(() => call((api, token) => api.getAgenda(token)), [call]);
  const { shown: agenda, load: loadAgenda } = useLoadedOnFocus(fetchAgenda, agendaToShow);
  return { agenda, loadAgenda };
};
