import { useCallback, useState } from "react";
import { useDeps } from "../deps";
import { useChecksOnScreen } from "../loading/useChecksOnScreen";
import { useSession } from "../session/SessionProvider";
import {
  afterInviteCancelled,
  afterInviteLoaded,
  afterInviteMade,
  afterShared,
  inviteCheckWaitMs,
  NOT_LOADED_YET,
  withoutNote,
  type InviteStep,
} from "./core";

export const useHouseholdInvite = () => {
  const { call, recheck } = useSession();
  const { joinCodeSharer } = useDeps();
  const [held, setHeld] = useState(NOT_LOADED_YET);
  const [busy, setBusy] = useState(false);

  const settle = useCallback(
    async (step: InviteStep) => {
      if (step.householdMayHaveChanged) {
        setBusy(true);
        await recheck().finally(() => setBusy(false));
      }
      setHeld(step.held);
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

  return {
    held,
    busy,
    tryAgain: () => setHeld(NOT_LOADED_YET),
    make: () => act(async () => afterInviteMade(held, await call((api, token) => api.createHouseholdInvite(token)))),
    cancel: () => act(async () => afterInviteCancelled(held, await call((api, token) => api.cancelHouseholdInvite(token)))),
    share: async (message: string) => {
      const shared = await joinCodeSharer.share(message);
      setHeld((current) => afterShared(current, shared));
    },
  };
};
