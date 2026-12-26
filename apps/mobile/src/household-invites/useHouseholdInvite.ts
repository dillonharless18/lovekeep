import type { WaitingJoinId } from "@lovekeep/shared";
import { useCallback, useState } from "react";
import { useDeps } from "../deps";
import { useChecksOnScreen } from "../loading/useChecksOnScreen";
import { useSession } from "../session/SessionProvider";
import {
  afterHouseholdRechecked,
  afterInviteCancelled,
  afterInviteLoaded,
  afterInviteMade,
  afterShared,
  afterJoinAnswered,
  afterReloaded,
  inviteCheckWaitMs,
  NOT_LOADED_YET,
  withoutNote,
  type InviteStep,
  type JoinAnswer,
} from "./inviting";

export const useHouseholdInvite = () => {
  const { call, recheck } = useSession();
  const { joinCodeSharer } = useDeps();
  const [held, setHeld] = useState(NOT_LOADED_YET);
  const [busy, setBusy] = useState(false);

  const settle = useCallback(
    async (step: InviteStep) => {
      if (!step.householdMayHaveChanged) return setHeld(step.held);
      setBusy(true);
      const rechecked = await recheck().finally(() => setBusy(false));
      setHeld((current) => afterHouseholdRechecked(current, step, rechecked));
    },
    [recheck],
  );

  const act = async (step: () => Promise<InviteStep>) => {
    setBusy(true);
    setHeld(withoutNote);
    try {
      await settle(await step());
    } finally {
      setBusy(false);
    }
  };

  const load = useCallback(() => call((api, token) => api.getHouseholdInvite(token)), [call]);
  const onLoaded = useCallback(
    (loaded: Awaited<ReturnType<typeof load>>) => settle(afterInviteLoaded(held, loaded)),
    [held, settle],
  );
  useChecksOnScreen(load, onLoaded, busy ? undefined : inviteCheckWaitMs(held));

  const answerJoin = (answer: JoinAnswer, id: WaitingJoinId) =>
    act(async () => {
      const answered = await call((api, token) =>
        answer === "confirm" ? api.confirmWaitingJoin(token, id) : api.declineWaitingJoin(token, id),
      );
      const next = afterJoinAnswered(held, answer, answered);
      switch (next.kind) {
        case "settled":
          return next.step;
        case "reload":
          return afterReloaded(held, await load());
      }
    });

  return {
    held,
    busy,
    tryAgain: () => setHeld(NOT_LOADED_YET),
    make: () => act(async () => afterInviteMade(held, await call((api, token) => api.createHouseholdInvite(token)))),
    cancel: () => act(async () => afterInviteCancelled(held, await call((api, token) => api.cancelHouseholdInvite(token)))),
    answerJoin,
    share: async (message: string) => {
      const shared = await joinCodeSharer.share(message);
      setHeld((current) => afterShared(current, shared));
    },
  };
};

export type HouseholdInvite = ReturnType<typeof useHouseholdInvite>;
