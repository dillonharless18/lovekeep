import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { useDeps } from "../deps";
import { useSession } from "./SessionProvider";

export const useHouseholdRefresh = () => {
  const { recheck } = useSession();
  const { appForeground } = useDeps();
  useFocusEffect(
    useCallback(() => {
      recheck();
      return appForeground.onReturn(recheck);
    }, [appForeground, recheck]),
  );
};
