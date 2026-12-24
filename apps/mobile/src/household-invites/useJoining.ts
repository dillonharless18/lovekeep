import { useCallback, useState } from "react";
import { useChecksOnScreen } from "../loading/useChecksOnScreen";
import { useSession } from "../session/SessionProvider";
import {
  afterCodeSent,
  afterCodeTyped,
  afterHouseholdFound,
  afterProgressChecked,
  afterWithdrawn,
  progressCheckWaitMs,
  type JoinShown,
  type JoinStep,
} from "./joining";

export const useJoining = (startsAs: JoinShown) => {
  const { call, recheck } = useSession();
  const [shown, setShown] = useState(startsAs);
  const [busy, setBusy] = useState(false);

  const settle = useCallback(
    async function settle(step: JoinStep): Promise<void> {
      switch (step.kind) {
        case "show":
          return setShown(step.shown);
        case "load-household":
          return settle(afterHouseholdFound(await call((api, token) => api.getHousehold(token))));
        case "go-home":
          setBusy(true);
          return recheck().finally(() => setBusy(false));
        case "session-decides":
          return;
      }
    },
    [call, recheck],
  );

  const act = async (step: () => Promise<JoinStep>) => {
    setBusy(true);
    try {
      await settle(await step());
    } finally {
      setBusy(false);
    }
  };

  const loadProgress = useCallback(() => call((api, token) => api.getJoinProgress(token)), [call]);
  const onProgress = useCallback(
    (progress: Awaited<ReturnType<typeof loadProgress>>) => settle(afterProgressChecked(shown, progress)),
    [settle, shown],
  );
  useChecksOnScreen(loadProgress, onProgress, busy ? undefined : progressCheckWaitMs(shown));

  return {
    shown,
    busy,
    tryAgain: () => setShown({ kind: "checking" }),
    enterCode: () => setShown({ kind: "enter-code" }),
    setUpInstead: () => setShown({ kind: "set-up" }),
    goHome: recheck,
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
