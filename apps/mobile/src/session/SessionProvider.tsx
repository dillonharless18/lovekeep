import {
  err,
  ok,
  type DeviceToken,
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
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { KinApi } from "../api/ports";
import { useDeps } from "../deps";
import { exportFileFor } from "../household-data/core";
import { sessionToRegisterDeviceFor, signOutPlan } from "../push/core";
import { uploadUnderWay } from "../recording/upload-under-way";
import {
  afterDeviceTokenUnregistered,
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

export type Session = {
  readonly state: SessionState;
  readonly retry: () => Promise<void>;
  readonly recheck: () => Promise<Result<void, "unreachable">>;
  readonly signIn: (provider: IdentityProvider) => Promise<Result<void, SignInFailure>>;
  readonly setUpHousehold: (setup: HouseholdSetup) => Promise<Result<void, "unreachable">>;
  readonly updateHousehold: (changes: HouseholdChanges) => Promise<Result<void, "unreachable">>;
  readonly deleteHousehold: () => Promise<Result<void, "unreachable" | "signed-out">>;
  readonly exportHousehold: () => Promise<Result<void, StayProblem | "share-failed">>;
  readonly signOut: () => Promise<Result<void, StayProblem>>;
  readonly signInAgain: () => Promise<void>;
  readonly call: <T, E extends string>(
    request: (api: KinApi, sessionToken: string) => Promise<Result<T, E>>,
  ) => Promise<Result<T, E | "unreachable">>;
};

type Save = (sessionToken: string) => Promise<Result<HouseholdView, SaveHouseholdError>>;

const SessionContext = createContext<Session | undefined>(undefined);

export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const { api, signInWith, sessionStore, exportSharer, pushRegistration, recordingLeftovers } = useDeps();
  const { t } = useTranslation();
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const stateNow = useRef<SessionState>(state);
  const keptDeviceToken = useRef<DeviceToken | undefined>(undefined);
  const deviceRegistration = useRef<Promise<void>>(Promise.resolve());
  const deviceRegistrationTriedFor = useRef<string | undefined>(undefined);

  const show = useCallback((next: SessionState) => {
    stateNow.current = next;
    setState(next);
  }, []);

  const apply = useCallback(
    async function apply<Problem extends string>(
      decision: SessionDecision<Problem>,
    ): Promise<Result<void, Problem | "unreachable">> {
      switch (decision.kind) {
        case "show":
          show(decision.state);
          return ok(undefined);
        case "sign-out":
          await sessionStore.clear();
          // No export or recording of this Household's data stays on the phone.
          await exportSharer.clearLeftovers();
          await recordingLeftovers.clearLeftovers();
          uploadUnderWay.release();
          show({ status: "signed-out" });
          return ok(undefined);
        case "check": {
          const loaded = await api.getHousehold(decision.sessionToken);
          return apply(afterHouseholdLoaded(stateNow.current, decision.sessionToken, loaded, decision.suggestedName));
        }
        case "stay":
          return err(decision.problem);
      }
    },
    [api, exportSharer, recordingLeftovers, sessionStore, show],
  );

  useEffect(() => {
    sessionStore.load().then((storedToken) => apply(afterLaunch(storedToken)));
  }, [apply, sessionStore]);

  useEffect(() => {
    recordingLeftovers.clearLeftovers();
  }, [recordingLeftovers]);

  useEffect(() => {
    const sessionToken = sessionToRegisterDeviceFor(state, deviceRegistrationTriedFor.current);
    if (!sessionToken) return;
    deviceRegistrationTriedFor.current = sessionToken;
    deviceRegistration.current = (async () => {
      const token = await pushRegistration.deviceToken(t("notifications.remindersChannel"));
      if (!token.ok) return;
      keptDeviceToken.current = token.value;
      await api.registerDeviceToken(sessionToken, token.value);
    })();
  }, [api, pushRegistration, state, t]);

  const retry = useCallback(async () => {
    const waitingName = suggestedNameOf(state);
    show({ status: "loading" });
    await apply(afterLaunch(await sessionStore.load(), waitingName));
  }, [apply, sessionStore, show, state]);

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

  const sessionToken = useCallback(() => {
    if (state.status !== "needs-setup" && state.status !== "ready") {
      throw new Error(`Signed-in call made while ${state.status}`);
    }
    return state.sessionToken;
  }, [state]);

  const saveHousehold = useCallback(
    async (save: Save): Promise<Result<void, "unreachable">> => {
      const token = sessionToken();
      return apply(afterHouseholdSaved(token, await save(token)));
    },
    [apply, sessionToken],
  );

  const recheck = useCallback(
    async () => apply<"unreachable">({ kind: "check", sessionToken: sessionToken() }),
    [apply, sessionToken],
  );

  const signInAgain = useCallback(async () => {
    await apply({ kind: "sign-out" });
  }, [apply]);

  const signOut = useCallback(async () => {
    const token = sessionToken();
    await deviceRegistration.current;
    const plan = signOutPlan(keptDeviceToken.current, await pushRegistration.tokenWithoutAsking());
    if (plan.kind === "sign-out") return apply<StayProblem>(plan);
    return apply(afterDeviceTokenUnregistered(await api.unregisterDeviceToken(token, plan.token)));
  }, [api, apply, pushRegistration, sessionToken]);

  const deleteHousehold = useCallback(async () => {
    const token = sessionToken();
    return apply(afterHouseholdDeleted(await api.deleteHousehold(token)));
  }, [api, apply, sessionToken]);

  const exportHousehold = useCallback(async () => {
    const token = sessionToken();
    const exported = await api.exportHousehold(token);
    if (!exported.ok) return apply(afterExportFailed(token, exported.error));
    return exportSharer.share(exportFileFor(exported.value));
  }, [api, apply, exportSharer, sessionToken]);

  const call = useCallback(
    async <T, E extends string>(
      request: (api: KinApi, sessionToken: string) => Promise<Result<T, E>>,
    ): Promise<Result<T, E | "unreachable">> => {
      const token = sessionToken();
      const result = await request(api, token);
      if (result.ok) return result;
      const settled = await apply(afterSignedInCallFailed(token, result.error));
      return settled.ok ? result : settled;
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
      signOut,
      signInAgain,
      call,
    }),
    [api, call, deleteHousehold, exportHousehold, recheck, retry, saveHousehold, signIn, signInAgain, signOut, state],
  );

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
};

export const useSession = () => {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession used outside SessionProvider");
  return session;
};

export const useHousehold = () => {
  const { state } = useSession();
  if (state.status !== "ready") throw new Error(`Household used while ${state.status}`);
  return state.household;
};
