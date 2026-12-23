import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

export const useLoadedOnFocus = <Answer, Shown>(
  request: () => Promise<Answer>,
  shownAfterLoading: (answer: Answer) => Shown | undefined,
) => {
  const [shown, setShown] = useState<Shown>();
  const latestRequest = useRef(0);

  const load = useCallback(async () => {
    const asked = ++latestRequest.current;
    const loaded = shownAfterLoading(await request());
    if (asked === latestRequest.current && loaded !== undefined) setShown(() => loaded);
  }, [request, shownAfterLoading]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { shown, load, setShown };
};
