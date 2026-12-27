import { MeetingId, type Result } from "@lovekeep/shared";
import { useLocalSearchParams } from "expo-router";
import { useCallback, type ReactNode } from "react";
import type { LovekeepApi } from "../api/ports";
import { useLoadedScreen } from "../loading/useLoadedScreen";
import { useSession } from "../session/SessionProvider";
import { Notice, Screen } from "../ui/Surfaces";
import { Heading } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { readingAfterLoading, type MeetingReadError } from "./core";

type Reading<T> = {
  readonly title: string;
  readonly unavailable: string;
  readonly read: (api: LovekeepApi, sessionToken: string, meetingId: MeetingId) => Promise<Result<T, MeetingReadError>>;
  readonly children: (value: T) => ReactNode;
};

const Titled = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <Screen>
    <Heading>{title}</Heading>
    {children}
  </Screen>
);

const LoadedReading = <T,>({
  meetingId,
  read,
  unavailable,
  children,
}: Reading<T> & { readonly meetingId: MeetingId }) => {
  const { call } = useSession();
  const request = useCallback(() => call((api, token) => read(api, token, meetingId)), [call, read, meetingId]);
  const { loaded, load } = useLoadedScreen(request, readingAfterLoading<T>);

  switch (loaded.kind) {
    case "loading":
      return null;
    case "unavailable":
      return <Notice message={unavailable} />;
    case "unreachable":
      return <UnreachableNotice onRetry={load} />;
    case "loaded":
      return children(loaded.value);
  }
};

export const MeetingReading = <T,>(reading: Reading<T>) => {
  const meetingId = MeetingId.safeParse(useLocalSearchParams<{ meeting?: string }>().meeting);
  return (
    <Titled title={reading.title}>
      {meetingId.success ? (
        <LoadedReading meetingId={meetingId.data} {...reading} />
      ) : (
        <Notice message={reading.unavailable} />
      )}
    </Titled>
  );
};
