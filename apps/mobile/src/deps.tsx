import type { IdentityProvider } from "@kin/shared";
import { createContext, useContext, type ReactNode } from "react";
import type { KinApi } from "./api/ports";
import type { ExportSharer } from "./household-data/ports";
import type { SessionStore } from "./session/ports";
import type { ProviderSignIn } from "./sign-in/ports";

// The app's ports. The composition root provides real adapters; tests provide
// fakes.
export type Deps = {
  readonly api: KinApi;
  // One sign-in per identity provider.
  readonly signInWith: Readonly<Record<IdentityProvider, ProviderSignIn>>;
  readonly sessionStore: SessionStore;
  readonly exportSharer: ExportSharer;
  // The phone's IANA time zone, which a new Meeting Schedule is set in.
  readonly deviceTimeZone: () => string;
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
