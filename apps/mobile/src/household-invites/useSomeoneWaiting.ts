import { err } from "@kin/shared";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { useDeps } from "../deps";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import { useSession } from "../session/SessionProvider";
import { someoneIsWaiting } from "./core";

export const useSomeoneWaiting = ({ canInvite }: { readonly canInvite: boolean }): boolean => {
  const { call } = useSession();
  const { appForeground } = useDeps();
  const loadInvite = useCallback(
    async () => (canInvite ? call((api, token) => api.getHouseholdInvite(token)) : err("no-household-invite")),
    [call, canInvite],
  );
  const { shown, load } = useLoadedOnFocus(loadInvite, someoneIsWaiting);
  useFocusEffect(useCallback(() => appForeground.onReturn(load), [appForeground, load]));
  return shown ?? false;
};
