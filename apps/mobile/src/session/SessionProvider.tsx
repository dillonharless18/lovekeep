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
import {
  afterUnregistering,
  beforeUnregistering,
  signOutStanding,
  stillSignedInAfter,
  type AfterUnregistering,
  type SignOutPresses,
  type StillSignedInReason,
} from "./sign-out";

export type SignOutPress = {
  readonly recordingStartedSince: () => boolean;
  readonly screen: () => "on-your-data" | "left";
};

export type Session = {
  readonly state: SessionState;
  readonly retry: () => Promise<void>;
  readonly recheck: () => Promise<Result<void, "unreachable">>;
  readonly signIn: (provider: IdentityProvider) => Promise<Result<void, SignInFailure>>;
  readonly setUpHousehold: (setup: HouseholdSetup) => Promise<Result<void, "unreachable">>;
  readonly updateHousehold: (changes: HouseholdChanges) => Promise<Result<void, "unreachable">>;
  readonly deleteHousehold: () => Promise<Result<void, "unreachable" | "signed-out">>;
  readonly exportHousehold: () => Promise<Result<void, StayProblem | "share-failed">>;
  readonly signOut: (press: SignOutPress) => Promise<Result<void, StayProblem>>;
  readonly stillSignedIn: StillSignedInReason | undefined;
  readonly stillSignedInSeen: () => void;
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
  const [stillSignedIn, setStillSignedIn] = useState<StillSignedInReason>();
  const stateNow = useRef<SessionState>(state);
  const keptDeviceToken = useRef<DeviceToken | undefined>(undefined);
  const deviceRegistration = useRef<Promise<void>>(Promise.resolve());
  const remindersOffFor = useRef<string | undefined>(undefined);
  const signOutPresses = useRef<SignOutPresses>({ newest: 0, answered: 0 });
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
          if (decision.by === "person") recordingsGivenUp.byEndingTheSession();
          await sessionStore.clear();
          // No export or recording of this Household's data stays on the phone.
          await exportSharer.clearLeftovers();
          await recordingLeftovers.clearLeftovers();
          uploadUnderWay.release();
          setStillSignedIn(undefined);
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
    await applyIfHeld(sessionToken(), { kind: "sign-out", by: "person" });
  }, [applyIfHeld, sessionToken]);

  const registerDeviceAgain = useCallback(
    (sessionToken: string) => {
      remindersOffFor.current = undefined;
      deviceRegistration.current = deviceRegistration.current.then(() => registerDevice(sessionToken));
    },
    [registerDevice],
  );

  const settleSignOut = useCallback(
    async (step: AfterUnregistering, token: string, press: number): Promise<Result<void, StayProblem>> => {
      const stays = () => {
        signOutPresses.current = { ...signOutPresses.current, answered: press };
      };
      switch (step.kind) {
        case "overtaken":
          return ok(undefined);
        case "sign-out":
          return applyIfHeld(token, step);
        case "register-again":
          registerDeviceAgain(token);
          return ok(undefined);
        case "drop":
          stays();
          if (step.registerAgain) registerDeviceAgain(token);
          return ok(undefined);
        case "stay":
          stays();
          if (step.registerAgain) registerDeviceAgain(token);
          return err(step.problem);
      }
    },
    [applyIfHeld, registerDeviceAgain],
  );

  const signOut = useCallback(async ({ recordingStartedSince, screen }: SignOutPress) => {
    const token = sessionToken();
    const press = signOutPresses.current.newest + 1;
    signOutPresses.current = { ...signOutPresses.current, newest: press };
    setStillSignedIn(undefined);
    const factsNow = () => ({
      sessionHeld: isSessionHeld(stateNow.current, token),
      standing: signOutStanding(press, signOutPresses.current),
      recordingStartedSince: recordingStartedSince(),
      remindersOff: remindersOffFor.current === token,
    });
    const settle = (step: AfterUnregistering) => {
      const reason = stillSignedInAfter(step, screen());
      if (reason) setStillSignedIn(reason);
      return settleSignOut(step, token, press);
    };

    await deviceRegistration.current;
    const plan = signOutPlan(keptDeviceToken.current, await pushRegistration.tokenWithoutAsking());
    const first = beforeUnregistering(factsNow(), plan);
    if (first.kind !== "unregister") return settle(first);
    const unregistered = await api.unregisterDeviceToken(token, first.token);
    if (unregistered.ok) remindersOffFor.current = token;
    return settle(afterUnregistering(factsNow(), unregistered));
  }, [api, pushRegistration, sessionToken, settleSignOut]);

  const deleteHousehold = useCallback(async () => {
    const token = sessionToken();
    const decision = afterHouseholdDeleted(await api.deleteHousehold(token));
    if (decision.kind === "sign-out") await thisPhone.forget();
    return applyIfHeld(token, decision);
  }, [api, applyIfHeld, sessionToken, thisPhone]);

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
      stillSignedIn,
      stillSignedInSeen: () => setStillSignedIn(undefined),
      signInAgain,
      call,
    }),
    [api, call, deleteHousehold, exportHousehold, recheck, retry, saveHousehold, signIn, signInAgain, signOut, state, stillSignedIn],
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
