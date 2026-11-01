import {
  err,
  ok,
  type CoupleChanges,
  type CoupleSetup,
  type CoupleView,
  type Result,
} from "@kin/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useDeps } from "../deps";
import {
  afterCoupleLoaded,
  afterCoupleSaved,
  afterLaunch,
  signInProblem,
  type SessionDecision,
  type SessionState,
} from "./core";

type Session = {
  readonly state: SessionState;
  readonly retry: () => Promise<void>;
  readonly signInWithApple: () => Promise<Result<void, "cancelled" | "failed" | "unreachable">>;
  readonly setUpCouple: (setup: CoupleSetup) => Promise<Result<void, "unreachable">>;
  readonly updateCouple: (changes: CoupleChanges) => Promise<Result<void, "unreachable">>;
};

type Save = (
  sessionToken: string,
) => Promise<
  Result<CoupleView, "couple-already-set-up" | "couple-not-set-up" | "signed-out" | "unreachable">
>;

const SessionContext = createContext<Session | undefined>(undefined);

// The shell around the session core: it loads through the ports, asks the
// core what follows, and carries out that decision.
export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const { api, appleSignIn, sessionStore } = useDeps();
  const [state, setState] = useState<SessionState>({ status: "loading" });

  const apply = useCallback(
    async function apply(decision: SessionDecision, suggestedName?: string): Promise<void> {
      switch (decision.kind) {
        case "show":
          setState(decision.state);
          return;
        case "sign-out":
          await sessionStore.clear();
          setState({ status: "signed-out" });
          return;
        case "check": {
          const loaded = await api.getCouple(decision.sessionToken);
          await apply(afterCoupleLoaded(decision.sessionToken, loaded, suggestedName));
          return;
        }
        case "stay":
          return;
      }
    },
    [api, sessionStore],
  );

  // The state starts as loading, so launch needs no reset; a retry does.
  useEffect(() => {
    sessionStore.load().then((storedToken) => apply(afterLaunch(storedToken)));
  }, [apply, sessionStore]);

  const retry = useCallback(async () => {
    setState({ status: "loading" });
    await apply(afterLaunch(await sessionStore.load()));
  }, [apply, sessionStore]);

  const signInWithApple = useCallback(async () => {
    const credential = await appleSignIn.signIn();
    if (!credential.ok) return credential;

    const signedIn = await api.signIn({
      provider: "apple",
      identityToken: credential.value.identityToken,
    });
    if (!signedIn.ok) return err(signInProblem(signedIn.error));

    const { sessionToken } = signedIn.value;
    await sessionStore.save(sessionToken);
    await apply({ kind: "check", sessionToken }, credential.value.givenName);
    return ok(undefined);
  }, [api, appleSignIn, apply, sessionStore]);

  const saveCouple = useCallback(
    async (save: Save): Promise<Result<void, "unreachable">> => {
      if (state.status !== "needs-setup" && state.status !== "ready") {
        throw new Error(`Couple saved while ${state.status}`);
      }
      const decision = afterCoupleSaved(state.sessionToken, await save(state.sessionToken));
      if (decision.kind === "stay") return err(decision.problem);
      await apply(decision);
      return ok(undefined);
    },
    [apply, state],
  );

  const session = useMemo<Session>(
    () => ({
      state,
      retry,
      signInWithApple,
      setUpCouple: (setup) => saveCouple((token) => api.setUpCouple(token, setup)),
      updateCouple: (changes) => saveCouple((token) => api.updateCouple(token, changes)),
    }),
    [api, retry, saveCouple, signInWithApple, state],
  );

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
};

export const useSession = () => {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession used outside SessionProvider");
  return session;
};

// For screens that only exist once the Couple is set up.
export const useCouple = () => {
  const { state } = useSession();
  if (state.status !== "ready") throw new Error(`Couple used while ${state.status}`);
  return state.couple;
};
