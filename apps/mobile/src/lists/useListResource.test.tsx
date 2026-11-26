import { ok } from "@kin/shared";
import { renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { makeFakeKinApi } from "../api/fake-kin-api";
import { makeFakeClock } from "../clock/fake-clock";
import { DepsProvider } from "../deps";
import { makeFakeExportSharer } from "../household-data/fake-export-sharer";
import { makeFakePushRegistration } from "../push/fake-push-registration";
import { makeFakeAudioRecorder } from "../recording/fake-audio-recorder";
import { makeFakeRecordingUploader } from "../recording/fake-recording-uploader";
import { makeFakeSessionStore } from "../session/fake-session-store";
import { SessionProvider } from "../session/SessionProvider";
import { makeFakeSignIn } from "../sign-in/fake-sign-in";
import { useListResource } from "./useListResource";

const recorder = makeFakeAudioRecorder();

const wrapper = ({ children }: { children: ReactNode }) => (
  <DepsProvider
    deps={{
      api: makeFakeKinApi(),
      signInWith: {
        apple: makeFakeSignIn("apple", { available: false }),
        google: makeFakeSignIn("google", { available: false }),
      },
      sessionStore: makeFakeSessionStore(),
      exportSharer: makeFakeExportSharer(),
      pushRegistration: makeFakePushRegistration(),
      deviceTimeZone: () => "UTC",
      clock: makeFakeClock(new Date("2026-11-21T15:00:00.000Z")),
      recordingLeftovers: recorder,
      useAudioRecorder: () => recorder,
      recordingUploader: makeFakeRecordingUploader(() => "refused"),
    }}
  >
    <SessionProvider>{children}</SessionProvider>
  </DepsProvider>
);

it("loads once when the caller passes new functions on every render", async () => {
  // A render loop shows only as repeated loads, so the count of list calls is the behaviour.
  let loads = 0;
  const list = async () => {
    loads += 1;
    return ok({ names: ["Mom"] });
  };
  const { result } = await renderHook(
    () =>
      useListResource({
        list,
        itemsIn: (listed: { readonly names: readonly string[] }) => listed.names,
        afterLoadFailed: () => ({ kind: "load-failed" as const }),
        afterCallFailed: () => ({ kind: "load-failed" as const }),
      }),
    { wrapper },
  );

  await waitFor(() => expect(result.current.items).toEqual(["Mom"]));
  expect(loads).toBe(1);
});
