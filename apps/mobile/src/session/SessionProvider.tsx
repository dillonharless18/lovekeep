import {
  err,
  ok,
  type HouseholdChanges,
  type HouseholdSetup,
  type HouseholdView,
  type IdentityProvider,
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
import type { KinApi } from "../api/ports";
import { useDeps } from "../deps";
import { exportFileFor } from "../household-data/core";
import {
  afterExportFailed,
  afterHouseholdDeleted,
  afterHouseholdLoaded,
  afterHouseholdSaved,
  afterLaunch,
  afterSignedInCallFailed,
  afterSignIn,
  afterSignInFailed,
  nameToSuggest,
  suggestedNameOf,
  type SaveHouseholdError,
  type SessionDecision,
  type SessionState,
  type StayProblem,
  type SignInFailure,
} from "./core";

type Session = {
  readonly state: SessionState;
  readonly retry: () => Promise<void>;
  readonly recheck: () => Promise<void>;
  readonly signIn: (provider: IdentityProvider) => Promise<Result<void, SignInFailure>>;
  readonly setUpHousehold: (setup: HouseholdSetup) => Promise<Result<void, "unreachable">>;
  readonly updateHousehold: (changes: HouseholdChanges) => Promise<Result<void, "unreachable">>;
  // Deletes the Household and all its data; once it's gone, the phone is
  // signed out.
  readonly deleteHousehold: () => Promise<Result<void, "unreachable">>;
  // Hands the Household's export to the share sheet.
  readonly exportHousehold: () => Promise<Result<void, StayProblem | "share-failed">>;
  // Any other call a signed-in screen makes, such as one to the Meeting
  // Schedule. Losing the session or the Household is handled here; every
  // result, failures included, goes back to the screen.
  readonly call: <T, E extends string>(
    request: (api: KinApi, sessionToken: string) => Promise<Result<T, E>>,
  ) => Promise<Result<T, E>>;
};

type Save = (sessionToken: string) => Promise<Result<HouseholdView, SaveHouseholdError>>;

const SessionContext = createContext<Session | undefined>(undefined);

// The shell around the session core: it loads through the ports, asks the
// core what follows, and carries out that decision.
export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const { api, signInWith, sessionStore, exportSharer } = useDeps();
  const [state, setState] = useState<SessionState>({ status: "loading" });

  const apply = useCallback(
    async function apply(decision: SessionDecision<StayProblem>): Promise<void> {
      switch (decision.kind) {
        case "show":
          setState(decision.state);
          return;
        case "sign-out":
          await sessionStore.clear();
          // No export of this Household's data stays on the phone.
          await exportSharer.clearLeftovers();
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
    [api, exportSharer, sessionStore],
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

  const signIn = useCallback(async (provider: IdentityProvider) => {
    const credential = await signInWith[provider].signIn();
    if (!credential.ok) return credential;
    const name = nameToSuggest(credential.value.givenName, state);

    const signedIn = await api.signIn({
      provider,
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
  }, [api, signInWith, apply, sessionStore, state]);

  // The session token, for a call only a signed-in phone can make.
  const sessionToken = useCallback(() => {
    if (state.status !== "needs-setup" && state.status !== "ready") {
      throw new Error(`Signed-in call made while ${state.status}`);
    }
    return state.sessionToken;
  }, [state]);

  // Carries out what follows a call. Staying put hands the problem back to
  // the screen, which tells the person.
  const settle = useCallback(
    async <Problem extends StayProblem>(
      decision: SessionDecision<Problem>,
    ): Promise<Result<void, Problem>> => {
      if (decision.kind === "stay") return err(decision.problem);
      await apply(decision);
      return ok(undefined);
    },
    [apply],
  );

  const saveHousehold = useCallback(
    async (save: Save): Promise<Result<void, "unreachable">> => {
      const token = sessionToken();
      return settle(afterHouseholdSaved(token, await save(token)));
    },
    [sessionToken, settle],
  );

  const recheck = useCallback(
    async () => apply({ kind: "check", sessionToken: sessionToken() }),
    [apply, sessionToken],
  );

  const deleteHousehold = useCallback(async () => {
    const token = sessionToken();
    return settle(afterHouseholdDeleted(await api.deleteHousehold(token)));
  }, [api, sessionToken, settle]);

  const exportHousehold = useCallback(async () => {
    const token = sessionToken();
    const exported = await api.exportHousehold(token);
    if (!exported.ok) return settle(afterExportFailed(token, exported.error));
    return exportSharer.share(exportFileFor(exported.value));
  }, [api, exportSharer, sessionToken, settle]);

  const call = useCallback(
    async <T, E extends string>(
      request: (api: KinApi, sessionToken: string) => Promise<Result<T, E>>,
    ): Promise<Result<T, E>> => {
      const token = sessionToken();
      const result = await request(api, token);
      if (!result.ok) {
        const decision = afterSignedInCallFailed(token, result.error);
        if (decision.kind !== "stay") await apply(decision);
      }
      return result;
    },
    [api, apply, sessionToken],
  );

  const session = useMemo<Session>(
    () => ({
      state,
      retry,
      recheck,
      signIn,
      setUpHousehold: (setup) => saveHousehold((token) => api.setUpHousehold(token, setup)),
      updateHousehold: (changes) => saveHousehold((token) => api.updateHousehold(token, changes)),
      deleteHousehold,
      exportHousehold,
      call,
    }),
    [api, call, deleteHousehold, exportHousehold, recheck, retry, saveHousehold, signIn, state],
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
