import { createContext, useContext, type ReactNode } from "react";
import type { KinApi } from "./api/ports";
import type { ExportSharer } from "./household-data/ports";
import type { SessionStore } from "./session/ports";
import type { AppleSignIn } from "./sign-in/ports";

// The app's ports. The composition root provides real adapters; tests provide
// fakes.
export type Deps = {
  readonly api: KinApi;
  readonly appleSignIn: AppleSignIn;
  readonly sessionStore: SessionStore;
  readonly exportSharer: ExportSharer;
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
