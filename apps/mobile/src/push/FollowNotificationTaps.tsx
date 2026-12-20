import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import { destinationOfTap } from "./core";

export const FollowNotificationTaps = () => {
  const { useLastNotificationTap } = useDeps();
  const tap = useLastNotificationTap();
  const { state } = useSession();
  const followed = useRef<string | undefined>(undefined);
  const ready = state.status === "ready";

  useEffect(() => {
    if (!ready || !tap || followed.current === tap.id) return;
    followed.current = tap.id;
    const destination = destinationOfTap(tap.data);
    if (destination) router.push(destination);
  }, [ready, tap]);

  return null;
};
