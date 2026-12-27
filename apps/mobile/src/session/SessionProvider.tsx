import {
  err,
  ok,
  type DeviceToken,
  type HouseholdChanges,
  type HouseholdSetup,
  type HouseholdView,
  type IdentityProvider,
  type Result,
} from "@lovekeep/shared";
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
import type { LovekeepApi } from "../api/ports";
import { useDeps } from "../deps";
import { afterExported } from "../household-data/core";
import { sessionToRegisterDeviceFor, signOutPlan } from "../push/core";
import { recordingsGivenUp } from "../recording/recordings-given-up";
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
  errorOnceSettled,
  isOvertaken,
  isSessionHeld,
  nameToSuggest,
  sessionTokenOf,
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
  readonly signOut: (isDropped: () => boolean) => Promise<Result<void, StayProblem>>;
  readonly signOutDropped: boolean;
  readonly signOutDropSeen: () => void;
  readonly signInAgain: () => Promise<void>;
  readonly call: <T, E extends string>(
    request: (api: LovekeepApi, sessionToken: string) => Promise<Result<T, E>>,
  ) => Promise<Result<T, E | "unreachable">>;
};

type Save = (sessionToken: string) => Promise<Result<HouseholdView, SaveHouseholdError>>;

const SessionContext = createContext<Session | undefined>(undefined);

export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const { api, signInWith, sessionStore, exportSharer, pushRegistration, recordingLeftovers, thisPhone } = useDeps();
  const { t } = useTranslation();
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [signOutDropped, setSignOutDropped] = useState(false);
  const stateNow = useRef<SessionState>(state);
  const keptDeviceToken = useRef<DeviceToken | undefined>(undefined);
  const deviceRegistration = useRef<Promise<void>>(Promise.resolve());
  const deviceRegistrationTriedFor = useRef<string | undefined>(undefined);

  const turnsTaken = useRef(0);
  const shownAt = useRef(0);

  const nextTurn = useCallback(() => ++turnsTaken.current, []);

  const show = useCallback((next: SessionState, askedAt: number) => {
    stateNow.current = next;
    shownAt.current = askedAt;
    setState(next);
  }, []);

  const apply = useCallback(
    async function apply<Problem extends string>(
      decision: SessionDecision<Problem>,
      askedAt: number = nextTurn(),
    ): Promise<Result<void, Problem | "unreachable">> {
      switch (decision.kind) {
        case "show":
          show(decision.state, askedAt);
          return ok(undefined);
        case "sign-out":
          await sessionStore.clear();
          // No export or recording of this Household's data stays on the phone.
          await exportSharer.clearLeftovers();
          await recordingLeftovers.clearLeftovers();
          uploadUnderWay.release();
          setSignOutDropped(false);
          show({ status: "signed-out" }, nextTurn());
          return ok(undefined);
        case "check": {
          const loaded = await api.getHousehold(decision.sessionToken);
          if (isOvertaken({ askedAt, shownAt: shownAt.current })) return ok(undefined);
          return apply(
            afterHouseholdLoaded(stateNow.current, decision.sessionToken, loaded, decision.suggestedName),
            askedAt,
          );
        }
        case "stay":
          return err(decision.problem);
      }
    },
    [api, exportSharer, nextTurn, recordingLeftovers, sessionStore, show],
  );

  useEffect(() => {
    sessionStore.load().then((storedToken) => apply(afterLaunch(storedToken)));
  }, [apply, sessionStore]);

  useEffect(() => {
    exportSharer.clearLeftovers();
    recordingLeftovers.clearLeftovers();
  }, [exportSharer, recordingLeftovers]);

  const registerDevice = useCallback(
    async (sessionToken: string) => {
      const token = await pushRegistration.deviceToken(t("notifications.remindersChannel"));
      if (!token.ok) return;
      keptDeviceToken.current = token.value;
      await api.registerDeviceToken(sessionToken, token.value);
    },
    [api, pushRegistration, t],
  );

  useEffect(() => {
    const sessionToken = sessionToRegisterDeviceFor(state, deviceRegistrationTriedFor.current);
    if (!sessionToken) return;
    deviceRegistrationTriedFor.current = sessionToken;
    deviceRegistration.current = registerDevice(sessionToken);
  }, [registerDevice, state]);

  const retry = useCallback(async () => {
    const waitingName = suggestedNameOf(state);
    show({ status: "loading" }, nextTurn());
    await apply(afterLaunch(await sessionStore.load(), waitingName));
  }, [apply, nextTurn, sessionStore, show, state]);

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

  const heldToken = sessionTokenOf(state);
  const sessionToken = useCallback(() => {
    if (heldToken === undefined) throw new Error("Signed-in call made without a session");
    return heldToken;
  }, [heldToken]);

  const applyIfHeld = useCallback(
    async <Problem extends string>(
      token: string,
      decision: SessionDecision<Problem>,
    ): Promise<Result<void, Problem | "unreachable">> =>
      isSessionHeld(stateNow.current, token) ? apply(decision) : ok(undefined),
    [apply],
  );

  const applyChosen = useCallback(
    <Problem extends string>(token: string, decision: SessionDecision<Problem>) => {
      if (decision.kind === "sign-out" && isSessionHeld(stateNow.current, token)) recordingsGivenUp.byEndingTheSession();
      return applyIfHeld(token, decision);
    },
    [applyIfHeld],
  );

  const saveHousehold = useCallback(
    async (save: Save): Promise<Result<void, "unreachable">> => {
      const token = sessionToken();
      return applyIfHeld(token, afterHouseholdSaved(token, await save(token)));
    },
    [applyIfHeld, sessionToken],
  );

  const recheck = useCallback(async (): Promise<Result<void, "unreachable">> => {
    const token = sessionToken();
    return applyIfHeld(token, { kind: "check", sessionToken: token });
  }, [applyIfHeld, sessionToken]);

  const signInAgain = useCallback(async () => {
    await applyChosen(sessionToken(), { kind: "sign-out" });
  }, [applyChosen, sessionToken]);

  const signOut = useCallback(async (isDropped: () => boolean) => {
    const token = sessionToken();
    const drop = () => {
      setSignOutDropped(true);
      return ok(undefined);
    };
    setSignOutDropped(false);
    await deviceRegistration.current;
    const plan = signOutPlan(keptDeviceToken.current, await pushRegistration.tokenWithoutAsking());
    if (!isSessionHeld(stateNow.current, token)) return ok(undefined);
    if (isDropped()) return drop();
    if (plan.kind === "sign-out") return applyChosen<StayProblem>(token, plan);
    const decision = afterDeviceTokenUnregistered(await api.unregisterDeviceToken(token, plan.token));
    if (!isSessionHeld(stateNow.current, token)) return ok(undefined);
    if (decision.kind !== "sign-out" || !isDropped()) return applyChosen(token, decision);
    deviceRegistration.current = registerDevice(token);
    return drop();
  }, [api, applyChosen, pushRegistration, registerDevice, sessionToken]);

  const deleteHousehold = useCallback(async () => {
    const token = sessionToken();
    const decision = afterHouseholdDeleted(await api.deleteHousehold(token));
    if (decision.kind === "sign-out") await thisPhone.forget();
    return applyChosen(token, decision);
  }, [api, applyChosen, sessionToken, thisPhone]);

  const exportHousehold = useCallback(async () => {
    const token = sessionToken();
    const exported = await api.exportHousehold(token);
    if (!exported.ok) return applyIfHeld(token, afterExportFailed(token, exported.error));
    const decision = afterExported(stateNow.current, token, exported.value);
    if (decision.kind === "drop") return ok(undefined);
    return exportSharer.share(decision.file, () => isSessionHeld(stateNow.current, token));
  }, [api, applyIfHeld, exportSharer, sessionToken]);

  const call = useCallback(
    async <T, E extends string>(
      request: (api: LovekeepApi, sessionToken: string) => Promise<Result<T, E>>,
    ): Promise<Result<T, E | "unreachable">> => {
      const token = sessionToken();
      const result = await request(api, token);
      if (result.ok) return result;
      const settled = await applyIfHeld(token, afterSignedInCallFailed(token, result.error));
      return settled.ok ? err(errorOnceSettled(stateNow.current, token, result.error)) : settled;
    },
    [api, applyIfHeld, sessionToken],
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
      signOutDropped,
      signOutDropSeen: () => setSignOutDropped(false),
      signInAgain,
      call,
    }),
    [api, call, deleteHousehold, exportHousehold, recheck, retry, saveHousehold, signIn, signInAgain, signOut, signOutDropped, state],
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
