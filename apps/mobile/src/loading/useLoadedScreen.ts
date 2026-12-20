import { useCallback, useEffect, useRef, useState } from "react";

export type Loading = { readonly kind: "loading" };

export const useLoadedScreen = <Answer, Screen>(
  request: () => Promise<Answer>,
  screenAfterLoading: (answer: Answer) => Screen | undefined,
) => {
  const [loaded, setLoaded] = useState<Screen | Loading>({ kind: "loading" });
  const showing = useRef(0);

  const stillShowing = useCallback(() => {
    const asked = showing.current;
    return () => showing.current === asked;
  }, []);

  const settle = useCallback(
    (answer: Answer) => {
      const screen = screenAfterLoading(answer);
      if (screen) setLoaded(screen);
    },
    [screenAfterLoading],
  );

  useEffect(() => {
    const current = stillShowing();
    request().then((answer) => current() && settle(answer));
    return () => {
      showing.current += 1;
    };
  }, [request, settle, stillShowing]);

  const load = useCallback(async () => {
    const current = stillShowing();
    const answer = await request();
    if (current()) settle(answer);
  }, [request, settle, stillShowing]);

  return { loaded, load, setLoaded, stillShowing };
};
