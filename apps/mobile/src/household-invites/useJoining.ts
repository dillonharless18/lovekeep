import { useNavigation } from "expo-router";
import { useCallback, useState } from "react";
import { useChecksOnScreen } from "../loading/useChecksOnScreen";
import { useSession } from "../session/SessionProvider";
import {
  afterCodeSent,
  afterCodeTyped,
  afterHouseholdFound,
  afterProgressChecked,
  afterReloadAtSetup,
  afterReloadForHome,
  afterWithdrawn,
  beforeYourData,
  progressCheckWaitMs,
  type JoinShown,
  type JoinStep,
} from "./joining";

type JoiningRoutes = { readonly openHome: () => void; readonly openYourData: () => void };

const CHECKING: JoinShown = { kind: "checking" };

export const useJoining = (startsAs: JoinShown, routes?: JoiningRoutes) => {
  const { call, recheck } = useSession();
  const navigation = useNavigation();
  const [shown, setShown] = useState(startsAs);
  const [busy, setBusy] = useState(false);

  const goHome = useCallback(async (from: JoinShown) => {
    setBusy(true);
    const reloaded = await recheck().finally(() => setBusy(false));
    if (!routes) {
      const next = afterReloadAtSetup(from, reloaded);
      if (next.kind === "show") setShown(next.shown);
      return;
    }
    if (afterReloadForHome({ isFocused: navigation.isFocused() }).kind === "open-home") routes.openHome();
  }, [navigation, recheck, routes]);

  const loadHousehold = useCallback(() => call((api, token) => api.getHousehold(token)), [call]);

  const settle = useCallback(
    async function settle(step: JoinStep, from: JoinShown): Promise<void> {
      switch (step.kind) {
        case "show":
          return setShown(step.shown);
        case "load-household":
          return settle(afterHouseholdFound(await loadHousehold()), from);
        case "go-home":
          return goHome(from);
        case "open-your-data":
          return routes?.openYourData();
        case "stay":
        case "session-decides":
          return;
      }
    },
    [goHome, loadHousehold, routes],
  );

  const act = async (step: () => Promise<JoinStep>, from: JoinShown = shown) => {
    setBusy(true);
    try {
      await settle(await step(), from);
    } finally {
      setBusy(false);
    }
  };

  const loadProgress = useCallback(() => call((api, token) => api.getJoinProgress(token)), [call]);
  const onProgress = useCallback(
    (progress: Awaited<ReturnType<typeof loadProgress>>) => settle(afterProgressChecked(shown, progress), shown),
    [settle, shown],
  );
  useChecksOnScreen(loadProgress, onProgress, busy ? undefined : progressCheckWaitMs(shown));

  return {
    shown,
    busy,
    tryAgain: () => setShown(CHECKING),
    enterCode: () => setShown({ kind: "enter-code" }),
    setUpInstead: () => act(async () => afterProgressChecked(CHECKING, await loadProgress()), CHECKING),
    goHome: () => goHome(shown),
    openYourData: () => act(async () => beforeYourData(await loadHousehold(), { isFocused: navigation.isFocused() })),
    send: (typed: string) =>
      act(async () => {
        const next = afterCodeTyped(typed);
        if (next.kind !== "send") return next;
        return afterCodeSent(await call((api, token) => api.redeemJoinCode(token, next.joinCode)));
      }),
    withdraw: () =>
      act(async () => {
        const withdrawn = await call((api, token) => api.withdrawWaitingJoin(token));
        return afterWithdrawn(shown, withdrawn, await loadProgress());
      }),
  };
};

export type Joining = ReturnType<typeof useJoining>;
