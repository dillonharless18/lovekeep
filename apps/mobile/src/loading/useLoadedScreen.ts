import { useCallback, useEffect, useState } from "react";

export type Loading = { readonly kind: "loading" };

export const useLoadedScreen = <Answer, Screen>(
  fetch: () => Promise<Answer>,
  screenAfterLoading: (answer: Answer) => Screen | undefined,
) => {
  const [loaded, setLoaded] = useState<Screen | Loading>({ kind: "loading" });

  const settle = useCallback(
    (answer: Answer) => {
      const screen = screenAfterLoading(answer);
      if (screen) setLoaded(screen);
    },
    [screenAfterLoading],
  );

  useEffect(() => {
    fetch().then(settle);
  }, [fetch, settle]);

  const load = useCallback(async () => settle(await fetch()), [fetch, settle]);

  return { loaded, load, setLoaded };
};
