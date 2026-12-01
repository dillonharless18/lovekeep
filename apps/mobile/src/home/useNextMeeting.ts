import type { AgendaView } from "@kin/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useSession } from "../session/SessionProvider";
import { homeAgendaAfterLoading } from "./core";

export const useNextMeeting = () => {
  const { call } = useSession();
  const [agenda, setAgenda] = useState<AgendaView | undefined>();
  const latestRequest = useRef(0);

  const loadAgenda = useCallback(async () => {
    const request = ++latestRequest.current;
    const load = homeAgendaAfterLoading(await call((api, token) => api.getAgenda(token)));
    if (request !== latestRequest.current) return;
    if (load.kind === "show") setAgenda(load.agenda);
  }, [call]);

  useFocusEffect(
    useCallback(() => {
      loadAgenda();
    }, [loadAgenda]),
  );

  return { agenda, loadAgenda };
};
