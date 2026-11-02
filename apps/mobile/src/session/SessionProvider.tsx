import {
  err,
  ok,
  type HouseholdChanges,
  type HouseholdSetup,
  type HouseholdView,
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
  afterHouseholdLoaded,
  afterHouseholdSaved,
  afterLaunch,
  afterSignIn,
  afterSignInFailed,
  nameToSuggest,
  suggestedNameOf,
  type SaveHouseholdError,
  type SessionDecision,
  type SessionState,
  type SignInFailure,
} from "./core";

type Session = {
  readonly state: SessionState;
  readonly retry: () => Promise<void>;
  readonly signInWithApple: () => Promise<Result<void, SignInFailure>>;
  readonly setUpHousehold: (setup: HouseholdSetup) => Promise<Result<void, "unreachable">>;
  readonly updateHousehold: (changes: HouseholdChanges) => Promise<Result<void, "unreachable">>;
};

type Save = (sessionToken: string) => Promise<Result<HouseholdView, SaveHouseholdError>>;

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
          const loaded = await api.getHousehold(decision.sessionToken);
          await apply(afterHouseholdLoaded(decision.sessionToken, loaded, decision.suggestedName));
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
    const waitingName = suggestedNameOf(state);
    setState({ status: "loading" });
    await apply(afterLaunch(await sessionStore.load(), waitingName));
  }, [apply, sessionStore, state]);

  const signInWithApple = useCallback(async () => {
    const credential = await appleSignIn.signIn();
    if (!credential.ok) return credential;
    const name = nameToSuggest(credential.value.givenName, state);

    const signedIn = await api.signIn({
      provider: "apple",
      identityToken: credential.value.identityToken,
    });
    if (!signedIn.ok) {
      await apply(afterSignInFailed(name));
      return signedIn;
    }

    const { sessionToken } = signedIn.value;
    await sessionStore.save(sessionToken);
    await apply(afterSignIn(sessionToken, name));
    return ok(undefined);
  }, [api, appleSignIn, apply, sessionStore, state]);

  const saveHousehold = useCallback(
    async (save: Save): Promise<Result<void, "unreachable">> => {
      if (state.status !== "needs-setup" && state.status !== "ready") {
        throw new Error(`Household saved while ${state.status}`);
      }
      const decision = afterHouseholdSaved(state.sessionToken, await save(state.sessionToken));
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
      setUpHousehold: (setup) => saveHousehold((token) => api.setUpHousehold(token, setup)),
      updateHousehold: (changes) => saveHousehold((token) => api.updateHousehold(token, changes)),
    }),
    [api, retry, saveHousehold, signInWithApple, state],
  );

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
};

export const useSession = () => {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession used outside SessionProvider");
  return session;
};

// For screens that only exist once the Household is set up.
export const useHousehold = () => {
  const { state } = useSession();
  if (state.status !== "ready") throw new Error(`Household used while ${state.status}`);
  return state.household;
};
