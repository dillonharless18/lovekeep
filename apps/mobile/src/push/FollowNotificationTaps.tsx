import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { useDeps } from "../deps";
import { outsideLinks } from "../recording/outside-links";
import { useSession } from "../session/SessionProvider";
import { tapToFollow } from "./core";

export const FollowNotificationTaps = () => {
  const { useLastNotificationTap } = useDeps();
  const tap = useLastNotificationTap();
  const { state } = useSession();
  const lastFollowedId = useRef<string | undefined>(undefined);
  const ready = state.status === "ready";

  useEffect(() => {
    const followed = tapToFollow({
      ready,
      tap,
      lastFollowedId: lastFollowedId.current,
      outsideLinksFollowed: outsideLinks.areFollowed(),
    });
    if (followed.kind === "wait") return;
    lastFollowedId.current = followed.tapId;
    if (followed.kind === "follow") router.push(followed.destination);
  }, [ready, tap]);

  return null;
};
