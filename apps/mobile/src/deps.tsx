import type { IdentityProvider } from "@lovekeep/shared";
import { createContext, useContext, type ReactNode } from "react";
import type { LovekeepApi } from "./api/ports";
import type { Clock } from "./clock/ports";
import type { AppForeground } from "./foreground/ports";
import type { ExportSharer } from "./household-data/ports";
import type { JoinCodeSharer } from "./household-invites/ports";
import type { ThisPhone } from "./phone/ports";
import type { LastNotificationTap, PushRegistration } from "./push/ports";
import type { AudioRecorder, RecordingNotesStore, RecordingUploader } from "./recording/ports";
import type { SessionStore } from "./session/ports";
import type { ProviderSignIn } from "./sign-in/ports";

export type Deps = {
  readonly api: LovekeepApi;
  readonly thisPhone: Pick<ThisPhone, "forget">;
  readonly signInWith: Readonly<Record<IdentityProvider, ProviderSignIn>>;
  readonly sessionStore: SessionStore;
  readonly exportSharer: ExportSharer;
  readonly joinCodeSharer: JoinCodeSharer;
  readonly pushRegistration: PushRegistration;
  readonly useLastNotificationTap: LastNotificationTap;
  readonly deviceTimeZone: () => string;
  readonly clock: Clock;
  readonly appForeground: AppForeground;
  readonly recordingLeftovers: Pick<AudioRecorder, "clearLeftovers">;
  readonly useAudioRecorder: () => AudioRecorder;
  readonly recordingUploader: RecordingUploader;
  readonly recordingNotesStore: RecordingNotesStore;
};

const DepsContext = createContext<Deps | undefined>(undefined);

export const DepsProvider = ({ deps, children }: { deps: Deps; children: ReactNode }) => (
  <DepsContext.Provider value={deps}>{children}</DepsContext.Provider>
);

export const useDeps = () => {
  const deps = useContext(DepsContext);
  if (!deps) throw new Error("useDeps used outside DepsProvider");
  return deps;
};
