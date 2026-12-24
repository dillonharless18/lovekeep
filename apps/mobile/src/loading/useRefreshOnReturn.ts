import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { useDeps } from "../deps";

export type FirstFocus = "loads" | "already-loaded";

export const useRefreshOnReturn = (refresh: () => void, firstFocus: FirstFocus) => {
  const { appForeground } = useDeps();
  const skipsNextFocus = useRef(firstFocus === "already-loaded");
  useFocusEffect(
    useCallback(() => {
      if (skipsNextFocus.current) skipsNextFocus.current = false;
      else refresh();
      return appForeground.onReturn(refresh);
    }, [appForeground, refresh]),
  );
};
