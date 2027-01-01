import {
  err,
  ok,
  type DeviceToken,
  type HouseholdChanges,
  type HouseholdSetup,
  type HouseholdView,
  type IdentityProvider,
  type LoveLanguages,
  type MemberId,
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
import { registeringIsRetried, sessionToRegisterDeviceFor, signOutPlan, type SignOutPlan } from "../push/core";
import { recordingsGivenUp } from "../recording/recordings-given-up";
import { unreachableIfSlow } from "../recording/unreachable-if-slow";
import { uploadUnderWay } from "../recording/upload-under-way";
import {
  afterExportFailed,
  afterAccountEnded,
  afterHouseholdLoaded,
  afterHouseholdSaved,
  afterLaunch,
  afterLoveLanguagesSet,
  afterSignedInCallFailed,
  afterSignIn,
  afterSignInFailed,
  errorOnceSettled,
  isOvertaken,
  holdsAHousehold,
  isSessionHeld,
  keepsNoRecording,
  nameToSuggest,
  sessionTokenOf,
  suggestedNameOf,
  type LoveLanguagesProblem,
  type RequestFailure,
  type SaveHouseholdError,
  type SessionDecision,
  type SessionEndedBy,
  type SessionState,
  type StayProblem,
  type EndAccountRefusal,
  type SignInFailure,
} from "./core";
import {
  afterUnregistering,
  beforeUnregistering,
  signOutStanding,
  signOutWaits,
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
  readonly setLoveLanguages: (memberId: MemberId, chosen: LoveLanguages) => Promise<Result<void, LoveLanguagesProblem>>;
  readonly leaveHousehold: () => Promise<Result<void, "last-linked-member" | "unreachable" | "signed-out">>;
  readonly deleteHousehold: () => Promise<Result<void, "other-member-linked" | "household-changed" | "unreachable" | "signed-out">>;
  readonly exportHousehold: () => Promise<Result<void, StayProblem | "share-failed">>;
  readonly householdHeld: () => boolean;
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
  const deviceRegistrations = useRef<Promise<unknown>>(Promise.resolve());
  const signOutPresses = useRef<SignOutPresses>({ newest: 0, settled: 0 });
  const newestSignOut = useRef<SignOutPress>({ recordingStartedSince: () => false, screen: () => "left" });
  const deviceRegistrationTriedFor = useRef<string | undefined>(undefined);

  const turnsTaken = useRef(0);
  const shownAt = useRef(0);

  const nextTurn = useCallback(() => ++turnsTaken.current, []);

  const signOutsSettled = useCallback(() => {
    signOutPresses.current = { ...signOutPresses.current, settled: signOutPresses.current.newest };
  }, []);

  const show = useCallback((next: SessionState, askedAt: number) => {
    stateNow.current = next;
    shownAt.current = askedAt;
    setState(next);
  }, []);

  const endSession = useCallback(
    async (by: SessionEndedBy) => {
      signOutsSettled();
      stateNow.current = { status: "signed-out" };
      shownAt.current = nextTurn();
      if (by === "person") recordingsGivenUp.byEndingTheSession();
      await sessionStore.clear();
      // No export or recording of this Household's data stays on the phone.
      await exportSharer.clearLeftovers();
      await recordingLeftovers.clearLeftovers();
      uploadUnderWay.release();
      setStillSignedIn(undefined);
      show({ status: "signed-out" }, nextTurn());
    },
    [exportSharer, nextTurn, recordingLeftovers, sessionStore, show, signOutsSettled],
  );

  const apply = useCallback(
    async function apply<Problem extends string>(
      decision: SessionDecision<Problem>,
      askedAt: number = nextTurn(),
    ): Promise<Result<void, Problem | "unreachable">> {
      switch (decision.kind) {
        case "show":
          show(decision.state, askedAt);
          if (keepsNoRecording(decision.state)) await recordingLeftovers.clearLeftovers();
          return ok(undefined);
        case "sign-out":
          await endSession(decision.by);
          return ok(undefined);
        case "check": {
          const loaded = await api.getHousehold(decision.sessionToken);
          if (isOvertaken({ askedAt, shownAt: shownAt.current })) return ok(undefined);
          return apply(
            afterHouseholdLoaded(stateNow.current, decision.sessionToken, loaded, decision.suggestedName),
            askedAt,
          );
        }
        case "recheck": {
          const checked = await apply<never>({ kind: "check", sessionToken: decision.sessionToken });
          return checked.ok ? err(decision.problem) : checked;
        }
        case "stay":
          return err(decision.problem);
      }
    },
    [api, endSession, nextTurn, recordingLeftovers, show],
  );

  useEffect(() => {
    sessionStore.load().then((storedToken) => apply(afterLaunch(storedToken)));
  }, [apply, sessionStore]);

  useEffect(() => {
    exportSharer.clearLeftovers();
    recordingLeftovers.clearLeftovers();
  }, [exportSharer, recordingLeftovers]);

  const startRegistering = useCallback((sessionToken: string) => {
    deviceRegistrationTriedFor.current = sessionToken;
    const registering = (async () => {
      const token = await pushRegistration.deviceToken(t("notifications.remindersChannel"));
      if (!token.ok) return token;
      keptDeviceToken.current = token.value;
      return api.registerDeviceToken(sessionToken, token.value);
    })().then((registered) => {
      if (registeringIsRetried(registered)) deviceRegistrationTriedFor.current = undefined;
    });
    deviceRegistrations.current = Promise.all([deviceRegistrations.current, registering]);
  }, [api, pushRegistration, t]);

  useEffect(() => {
    const sessionToken = sessionToRegisterDeviceFor(state, deviceRegistrationTriedFor.current);
    if (!sessionToken || !isSessionHeld(stateNow.current, sessionToken) || signOutWaits(signOutPresses.current)) return;
    startRegistering(sessionToken);
  }, [startRegistering, state]);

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

  const householdHeld = useCallback(() => heldToken !== undefined && holdsAHousehold(stateNow.current, heldToken), [heldToken]);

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

  const setLoveLanguages = useCallback(
    async (memberId: MemberId, chosen: LoveLanguages) => {
      const token = sessionToken();
      return applyIfHeld(token, afterLoveLanguagesSet(token, await api.setLoveLanguages(token, memberId, chosen)));
    },
    [api, applyIfHeld, sessionToken],
  );

  const recheck = useCallback(async (): Promise<Result<void, "unreachable">> => {
    const token = sessionToken();
    return applyIfHeld(token, { kind: "check", sessionToken: token });
  }, [applyIfHeld, sessionToken]);

  const signInAgain = useCallback(async () => {
    await applyIfHeld(sessionToken(), { kind: "sign-out", by: "person" });
  }, [applyIfHeld, sessionToken]);

  const settleSignOut = useCallback(
    async (token: string, step: AfterUnregistering): Promise<Result<void, StayProblem>> => {
      const reason = stillSignedInAfter(step, newestSignOut.current.screen());
      if (reason) setStillSignedIn(reason);
      switch (step.kind) {
        case "overtaken":
          return ok(undefined);
        case "sign-out":
          return applyIfHeld(token, step);
        case "register-again":
        case "drop":
        case "stay":
          signOutsSettled();
          startRegistering(token);
          return step.kind === "stay" ? err(step.problem) : ok(undefined);
      }
    },
    [applyIfHeld, signOutsSettled, startRegistering],
  );

  const signOut = useCallback(async (pressed: SignOutPress) => {
    const token = sessionToken();
    if (!isSessionHeld(stateNow.current, token)) return ok(undefined);
    const press = signOutPresses.current.newest + 1;
    signOutPresses.current = { ...signOutPresses.current, newest: press };
    newestSignOut.current = pressed;
    setStillSignedIn(undefined);
    const factsNow = () => ({
      sessionHeld: isSessionHeld(stateNow.current, token),
      standing: signOutStanding(press, signOutPresses.current),
      recordingStartedSince: newestSignOut.current.recordingStartedSince(),
    });
    const settle = (step: AfterUnregistering) => settleSignOut(token, step);

    const planned = deviceRegistrations.current.then(async () =>
      ok(signOutPlan(keptDeviceToken.current, await pushRegistration.tokenWithoutAsking())),
    );
    const plan = await unreachableIfSlow<SignOutPlan, never>(planned);
    const first = beforeUnregistering(factsNow(), plan);
    if (first.kind !== "unregister") return settle(first);
    const asked = api.unregisterDeviceToken(token, first.token);
    const unregistered = await unreachableIfSlow(asked);
    void asked.then((answer) => (answer === unregistered ? undefined : settle(afterUnregistering(factsNow(), answer))));
    return settle(afterUnregistering(factsNow(), unregistered));
  }, [api, pushRegistration, sessionToken, settleSignOut]);

  const endAccount = useCallback(
    async <Refusal extends EndAccountRefusal>(
      request: (sessionToken: string) => Promise<Result<void, Refusal | "household-not-set-up" | RequestFailure>>,
    ): Promise<Result<void, Refusal | RequestFailure>> => {
      const token = sessionToken();
      const decision = afterAccountEnded(token, await request(token));
      if (decision.kind === "sign-out") await thisPhone.forget();
      return applyIfHeld(token, decision);
    },
    [applyIfHeld, sessionToken, thisPhone],
  );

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
      setLoveLanguages,
      leaveHousehold: () => endAccount(api.leaveHousehold),
      deleteHousehold: () => endAccount(api.deleteHousehold),
      exportHousehold,
      householdHeld,
      signOut,
      stillSignedIn,
      stillSignedInSeen: () => setStillSignedIn(undefined),
      signInAgain,
      call,
    }),
    [api, call, endAccount, exportHousehold, householdHeld, recheck, retry, saveHousehold, setLoveLanguages, signIn, signInAgain, signOut, state, stillSignedIn],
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
