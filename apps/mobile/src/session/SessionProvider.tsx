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
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { SaveCoupleError, SignInError } from "../api/errors";
import { useDeps } from "../deps";
import {
  afterCoupleLoaded,
  afterCoupleSaved,
  afterLaunch,
  afterSignIn,
  type SessionDecision,
  type SessionState,
} from "./core";

type Session = {
  readonly state: SessionState;
  readonly retry: () => Promise<void>;
  readonly signInWithApple: () => Promise<Result<void, "cancelled" | "failed" | SignInError>>;
  readonly setUpCouple: (setup: CoupleSetup) => Promise<Result<void, "unreachable">>;
  readonly updateCouple: (changes: CoupleChanges) => Promise<Result<void, "unreachable">>;
};

type Save = (sessionToken: string) => Promise<Result<CoupleView, SaveCoupleError>>;

const SessionContext = createContext<Session | undefined>(undefined);

// The shell around the session core: it loads through the ports, asks the
// core what follows, and carries out that decision.
export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const { api, appleSignIn, sessionStore } = useDeps();
  const [state, setState] = useState<SessionState>({ status: "loading" });

  const apply = useCallback(
    async function apply(decision: SessionDecision): Promise<void> {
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
          await apply(afterCoupleLoaded(decision.sessionToken, loaded, decision.suggestedName));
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

  // Apple shares the name only on someone's first sign-in. If Kin can't
  // complete that one, the name is kept for the next attempt.
  const nameFromApple = useRef<string | undefined>(undefined);

  const signInWithApple = useCallback(async () => {
    const credential = await appleSignIn.signIn();
    if (!credential.ok) return credential;
    nameFromApple.current = credential.value.givenName ?? nameFromApple.current;

    const signedIn = await api.signIn({
      provider: "apple",
      identityToken: credential.value.identityToken,
    });
    if (!signedIn.ok) return signedIn;

    const { sessionToken } = signedIn.value;
    await sessionStore.save(sessionToken);
    await apply(afterSignIn(sessionToken, nameFromApple.current));
    nameFromApple.current = undefined;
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
