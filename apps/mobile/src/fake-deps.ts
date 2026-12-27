import type { IdentityProvider } from "@lovekeep/shared";
import { makeFakeLovekeepApi } from "./api/fake-lovekeep-api";
import { makeFakeClock } from "./clock/fake-clock";
import type { Deps } from "./deps";
import { makeFakeAppForeground } from "./foreground/fake-app-foreground";
import { makeFakeExportSharer } from "./household-data/fake-export-sharer";
import { makeFakeJoinCodeSharer } from "./household-invites/fake-join-code-sharer";
import { makeFakePhoneIdStore } from "./phone/fake-phone-id-store";
import { makeThisPhone } from "./phone/this-phone";
import { makeFakePushRegistration } from "./push/fake-push-registration";
import { makeFakeAudioRecorder, type FakeAudioRecorder } from "./recording/fake-audio-recorder";
import { makeFakeRecordingNotesStore } from "./recording/fake-recording-notes-store";
import { makeFakeRecordingUploader } from "./recording/fake-recording-uploader";
import { makeFakeSessionStore } from "./session/fake-session-store";
import { makeFakeSignIn } from "./sign-in/fake-sign-in";
import type { ProviderSignIn } from "./sign-in/ports";

export type FakeDepsOverrides = Partial<Omit<Deps, "signInWith" | "recordingLeftovers">> & {
  readonly signInWith?: Partial<Record<IdentityProvider, ProviderSignIn>>;
  readonly audioRecorder?: FakeAudioRecorder;
};

export const makeFakeDeps = ({
  audioRecorder = makeFakeAudioRecorder(),
  useAudioRecorder = () => audioRecorder,
  signInWith,
  ...overrides
}: FakeDepsOverrides = {}): Deps => ({
  api: makeFakeLovekeepApi(),
  thisPhone: makeThisPhone(makeFakePhoneIdStore(), () => "a1000000-0000-4000-8000-000000000001"),
  sessionStore: makeFakeSessionStore(),
  exportSharer: makeFakeExportSharer(),
  joinCodeSharer: makeFakeJoinCodeSharer(),
  deviceTimeZone: () => "America/New_York",
  clock: makeFakeClock(new Date("2026-11-21T15:00:00.000Z")),
  appForeground: makeFakeAppForeground(),
  pushRegistration: makeFakePushRegistration(),
  useLastNotificationTap: () => undefined,
  recordingUploader: makeFakeRecordingUploader(() => "refused"),
  recordingNotesStore: makeFakeRecordingNotesStore(),
  ...overrides,
  recordingLeftovers: audioRecorder,
  useAudioRecorder,
  signInWith: { apple: makeFakeSignIn("apple"), google: makeFakeSignIn("google"), ...signInWith },
});
