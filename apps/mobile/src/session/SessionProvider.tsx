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
import { AppState } from "react-native";
import type { KinApi } from "../api/ports";
import { useDeps } from "../deps";
import { exportFileFor } from "../household-data/core";
import { availableOffline } from "../offline/core";
import { collectOfflineHousehold } from "../offline/sync";
import { sessionToRegisterDeviceFor, signOutPlan } from "../push/core";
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

type Session = {
  readonly state: SessionState;
  readonly retry: () => Promise<void>;
  readonly recheck: () => Promise<void>;
  readonly viewSavedHousehold: () => Promise<boolean>;
  readonly refreshSavedHousehold: () => void;
  readonly clearSavedHousehold: () => Promise<void>;
  readonly signIn: (provider: IdentityProvider) => Promise<Result<void, SignInFailure>>;
  readonly setUpHousehold: (setup: HouseholdSetup) => Promise<Result<void, "unreachable">>;
  readonly updateHousehold: (changes: HouseholdChanges) => Promise<Result<void, "unreachable">>;
  readonly deleteHousehold: () => Promise<Result<void, "unreachable" | "signed-out">>;
  readonly exportHousehold: () => Promise<Result<void, StayProblem | "share-failed">>;
  readonly signOut: () => Promise<Result<void, StayProblem>>;
  readonly signInAgain: () => Promise<void>;
  readonly call: <T, E extends string>(
    request: (api: KinApi, sessionToken: string) => Promise<Result<T, E>>,
  ) => Promise<Result<T, E>>;
};

type Save = (sessionToken: string) => Promise<Result<HouseholdView, SaveHouseholdError>>;

const SessionContext = createContext<Session | undefined>(undefined);

export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const { api, signInWith, sessionStore, offlineStore, exportSharer, pushRegistration, clock } = useDeps();
  const { t } = useTranslation();
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const keptDeviceToken = useRef<DeviceToken | undefined>(undefined);
  const deviceRegistration = useRef<Promise<void>>(Promise.resolve());
  const deviceRegistrationTriedFor = useRef<string | undefined>(undefined);
  const currentToken = useRef<string | undefined>(undefined);
  const snapshotRequest = useRef(0);
  const checkingConnection = useRef(false);

  const remember = useCallback((sessionToken: string, household: HouseholdView) => {
    if (!offlineStore || currentToken.current !== sessionToken) return;
    const request = ++snapshotRequest.current;
    const now = clock.now();
    void collectOfflineHousehold(api, sessionToken, household, now).then((saved) => {
      if (currentToken.current !== sessionToken || snapshotRequest.current !== request) return;
      if (saved === "keep-existing") return;
      return saved === "clear" ? offlineStore.clear() : offlineStore.save(sessionToken, saved);
    }).catch(() => undefined);
  }, [api, clock, offlineStore]);

  const viewSavedFor = useCallback(async (sessionToken: string, householdId?: HouseholdView["id"]) => {
    const saved = availableOffline(await offlineStore?.load(sessionToken), clock.now());
    if (!saved || currentToken.current !== sessionToken) return false;
    if (householdId !== undefined && saved.householdId !== householdId) return false;
    setState({ status: "offline", household: saved });
    return true;
  }, [clock, offlineStore]);

  const apply = useCallback(
    async function apply(decision: SessionDecision<string>): Promise<void> {
      switch (decision.kind) {
        case "show":
          setState(decision.state);
          if (decision.state.status === "ready") {
            remember(decision.state.sessionToken, decision.state.household);
          }
          return;
        case "sign-out":
          currentToken.current = undefined;
          snapshotRequest.current++;
          await Promise.all([sessionStore.clear(), offlineStore?.clear(), exportSharer.clearLeftovers()]);
          setState({ status: "signed-out" });
          return;
        case "check": {
          const token = decision.sessionToken;
          const loaded = await api.getHousehold(token);
          if (currentToken.current !== token) return;
          if (!loaded.ok && loaded.error === "unreachable" && await viewSavedFor(token)) return;
          if (!loaded.ok && loaded.error === "household-not-set-up") {
            snapshotRequest.current++;
            await offlineStore?.clear();
          }
          if (currentToken.current === token) {
            await apply(afterHouseholdLoaded(token, loaded, decision.suggestedName));
          }
          return;
        }
        case "stay":
          return;
      }
    },
    [api, exportSharer, offlineStore, remember, sessionStore, viewSavedFor],
  );

  useEffect(() => {
    sessionStore.load().then((storedToken) => {
      currentToken.current = storedToken;
      if (!storedToken) void offlineStore?.clear();
      return apply(afterLaunch(storedToken));
    }).catch(() => setState({ status: "unreachable" }));
  }, [apply, offlineStore, sessionStore]);

  useEffect(() => {
    const sessionToken = sessionToRegisterDeviceFor(state, deviceRegistrationTriedFor.current);
    if (!sessionToken) return;
    deviceRegistrationTriedFor.current = sessionToken;
    deviceRegistration.current = (async () => {
      const token = await pushRegistration.deviceToken(t("notifications.remindersChannel"));
      if (!token.ok || currentToken.current !== sessionToken) return;
      keptDeviceToken.current = token.value;
      await api.registerDeviceToken(sessionToken, token.value);
    })();
  }, [api, pushRegistration, state, t]);

  const retry = useCallback(async () => {
    if (checkingConnection.current) return;
    checkingConnection.current = true;
    const waitingName = suggestedNameOf(state);
    if (state.status !== "offline") setState({ status: "loading" });
    try {
      const storedToken = await sessionStore.load();
      currentToken.current = storedToken;
      await apply(afterLaunch(storedToken, waitingName));
    } catch {
      setState({ status: "unreachable" });
    } finally {
      checkingConnection.current = false;
    }
  }, [apply, sessionStore, state]);

  useEffect(() => {
    if (state.status !== "offline") return;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void retry();
    });
    return () => subscription.remove();
  }, [retry, state.status]);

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
    currentToken.current = sessionToken;
    await apply(afterSignIn(sessionToken, name));
    return ok(undefined);
  }, [api, signInWith, apply, sessionStore, state]);

  const sessionToken = useCallback(() => {
    if (state.status !== "needs-setup" && state.status !== "ready") {
      throw new Error(`Signed-in call made while ${state.status}`);
    }
    return state.sessionToken;
  }, [state]);

  const settle = useCallback(
    async <Problem extends string>(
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
      const saved = await save(token);
      if (currentToken.current !== token) return err("unreachable");
      return settle(afterHouseholdSaved(token, saved));
    },
    [sessionToken, settle],
  );

  const recheck = useCallback(
    async () => apply({ kind: "check", sessionToken: sessionToken() }),
    [apply, sessionToken],
  );

  const signInAgain = useCallback(() => apply({ kind: "sign-out" }), [apply]);

  const viewSavedHousehold = useCallback(() =>
    state.status === "ready" ? viewSavedFor(state.sessionToken, state.household.id) : Promise.resolve(false),
  [state, viewSavedFor]);

  const refreshSavedHousehold = useCallback(() => {
    if (state.status === "ready") remember(state.sessionToken, state.household);
  }, [remember, state]);

  const clearSavedHousehold = useCallback(async () => {
    if (state.status !== "ready" || currentToken.current !== state.sessionToken) return;
    snapshotRequest.current++;
    await offlineStore?.clear();
  }, [offlineStore, state]);

  const signOut = useCallback(async () => {
    const token = sessionToken();
    await deviceRegistration.current;
    const plan = signOutPlan(keptDeviceToken.current, await pushRegistration.tokenWithoutAsking());
    if (currentToken.current !== token) return ok(undefined);
    if (plan.kind === "sign-out") return settle<StayProblem>(plan);
    const result = await api.unregisterDeviceToken(token, plan.token);
    if (currentToken.current !== token) return ok(undefined);
    return settle(afterDeviceTokenUnregistered(result));
  }, [api, pushRegistration, sessionToken, settle]);

  const deleteHousehold = useCallback(async () => {
    const token = sessionToken();
    const result = await api.deleteHousehold(token);
    if (currentToken.current !== token) return err("signed-out");
    return settle(afterHouseholdDeleted(result));
  }, [api, sessionToken, settle]);

  const exportHousehold = useCallback(async () => {
    const token = sessionToken();
    const exported = await api.exportHousehold(token);
    if (currentToken.current !== token) return err("unreachable");
    if (!exported.ok) return settle(afterExportFailed(token, exported.error));
    return exportSharer.share(exportFileFor(exported.value));
  }, [api, exportSharer, sessionToken, settle]);

  const call = useCallback(
    async <T, E extends string>(
      request: (api: KinApi, sessionToken: string) => Promise<Result<T, E>>,
    ): Promise<Result<T, E>> => {
      const token = sessionToken();
      const result = await request(api, token);
      if (currentToken.current === token && !result.ok) {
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
      viewSavedHousehold,
      refreshSavedHousehold,
      clearSavedHousehold,
      signIn,
      setUpHousehold: (setup) => saveHousehold((token) => api.setUpHousehold(token, setup)),
      updateHousehold: (changes) => saveHousehold((token) => api.updateHousehold(token, changes)),
      deleteHousehold,
      exportHousehold,
      signOut,
      signInAgain,
      call,
    }),
    [api, call, clearSavedHousehold, deleteHousehold, exportHousehold, recheck, retry, refreshSavedHousehold,
      saveHousehold, signIn, signInAgain, signOut, state, viewSavedHousehold],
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
