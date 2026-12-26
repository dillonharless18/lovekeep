import {
  readJoinCode,
  type HouseholdView,
  type JoinCode,
  type JoinProgress,
  type Result,
  type WaitingToJoin,
} from "@lovekeep/shared";
import type { LoadHouseholdError, RequestFailure } from "../session/core";
import { JOIN_CHECK_WAIT_MS, type RedeemJoinCodeError, type WithdrawWaitingJoinError } from "./core";

type EnterCodeNotice =
  | "join.notACode"
  | "join.codeNotValid"
  | "join.notJustYet"
  | "join.waitEnded"
  | "join.withdrew"
  | "common.unreachable";

type WaitingNotice =
  | "join.stillWaiting"
  | "join.notJustYet"
  | "join.cantCheck"
  | "common.unreachable";

export type JoinNotice = EnterCodeNotice | WaitingNotice;

export type JoinShown =
  | { readonly kind: "checking" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "set-up" }
  | { readonly kind: "enter-code"; readonly notice?: EnterCodeNotice }
  | { readonly kind: "waiting"; readonly notice?: WaitingNotice; readonly onAnotherCode?: true }
  | { readonly kind: "own-household" }
  | { readonly kind: "already-in" };

export type JoinStep =
  | { readonly kind: "show"; readonly shown: JoinShown }
  | { readonly kind: "load-household" }
  | { readonly kind: "go-home" }
  | { readonly kind: "open-your-data" }
  | { readonly kind: "stay" }
  | { readonly kind: "session-decides" };

const show = (shown: JoinShown): JoinStep => ({ kind: "show", shown });
const enterCode = (notice: EnterCodeNotice) => show({ kind: "enter-code", notice });
const stillWaiting = (shown: JoinShown, notice?: WaitingNotice) =>
  show({
    kind: "waiting",
    ...(notice && { notice }),
    ...(shown.kind === "waiting" && shown.onAnotherCode && { onAnotherCode: true }),
  });

export type SendCode = { readonly kind: "send"; readonly joinCode: JoinCode };

export const afterCodeTyped = (typed: string): SendCode | JoinStep => {
  const read = readJoinCode(typed);
  return read.ok ? { kind: "send", joinCode: read.value } : enterCode("join.notACode");
};

export const afterCodeSent = (redeemed: Result<WaitingToJoin, RedeemJoinCodeError>): JoinStep => {
  if (redeemed.ok) return show({ kind: "waiting" });
  switch (redeemed.error) {
    case "join-code-not-valid":
      return enterCode("join.codeNotValid");
    case "already-waiting-to-join":
      return show({ kind: "waiting", onAnotherCode: true });
    case "already-in-this-household":
      return show({ kind: "already-in" });
    case "household-already-set-up":
      return { kind: "load-household" };
    case "rate-limited":
      return enterCode("join.notJustYet");
    case "unreachable":
      return enterCode("common.unreachable");
    case "signed-out":
      return { kind: "session-decides" };
  }
};

const everyoneIsIn = ({ members }: HouseholdView) => members.every(({ linked }) => linked);

export const afterHouseholdFound = (loaded: Result<HouseholdView, LoadHouseholdError>): JoinStep => {
  if (loaded.ok) return everyoneIsIn(loaded.value) ? { kind: "go-home" } : show({ kind: "own-household" });
  switch (loaded.error) {
    case "unreachable":
      return enterCode("common.unreachable");
    case "household-not-set-up":
    case "signed-out":
      return { kind: "session-decides" };
  }
};

export const beforeYourData = (
  loaded: Result<HouseholdView, LoadHouseholdError>,
  { isFocused }: { readonly isFocused: boolean },
): JoinStep => {
  if (!isFocused) return { kind: "stay" };
  const next = afterHouseholdFound(loaded);
  return next.kind === "show" && next.shown.kind === "own-household" ? { kind: "open-your-data" } : next;
};

const afterCheckFailed = (shown: JoinShown, error: RequestFailure): JoinStep => {
  if (error === "signed-out") return { kind: "session-decides" };
  return shown.kind === "waiting" ? stillWaiting(shown, "join.cantCheck") : show({ kind: "unreachable" });
};

export type ReloadedFrom = {
  readonly shown: JoinShown;
  readonly atSetup: boolean;
  readonly isFocused: boolean;
};

export const afterReloadForHome = (
  reloaded: Result<void, "unreachable">,
  { shown, atSetup, isFocused }: ReloadedFrom,
): JoinStep | { readonly kind: "open-home" } => {
  if (!atSetup) return isFocused ? { kind: "open-home" } : { kind: "stay" };
  if (reloaded.ok) return { kind: "session-decides" };
  return shown.kind === "enter-code" ? enterCode("common.unreachable") : afterCheckFailed(shown, reloaded.error);
};

const noticeOnceReached = (shown: JoinShown): WaitingNotice | undefined => {
  if (shown.kind !== "waiting") return undefined;
  return shown.notice === "join.cantCheck" || shown.notice === "common.unreachable" ? undefined : shown.notice;
};

export const afterProgressChecked = (
  shown: JoinShown,
  progress: Result<JoinProgress, RequestFailure>,
): JoinStep => {
  if (!progress.ok) return afterCheckFailed(shown, progress.error);
  switch (progress.value.status) {
    case "has-household":
      return { kind: "go-home" };
    case "waiting":
      return stillWaiting(shown, noticeOnceReached(shown));
    case "not-waiting":
      return shown.kind === "waiting" ? enterCode("join.waitEnded") : show({ kind: "set-up" });
  }
};

const whyStillWaiting = (withdrawn: Result<void, WithdrawWaitingJoinError>): WaitingNotice => {
  if (withdrawn.ok) return "join.stillWaiting";
  switch (withdrawn.error) {
    case "rate-limited":
      return "join.notJustYet";
    case "unreachable":
      return "common.unreachable";
    case "no-waiting-join":
    case "signed-out":
      return "join.stillWaiting";
  }
};

export const afterWithdrawn = (
  shown: JoinShown,
  withdrawn: Result<void, WithdrawWaitingJoinError>,
  progress: Result<JoinProgress, RequestFailure>,
): JoinStep => {
  if (!progress.ok) {
    return progress.error === "signed-out" ? { kind: "session-decides" } : stillWaiting(shown, "common.unreachable");
  }
  switch (progress.value.status) {
    case "has-household":
      return { kind: "go-home" };
    case "waiting":
      return stillWaiting(shown, whyStillWaiting(withdrawn));
    case "not-waiting":
      return enterCode(withdrawn.ok ? "join.withdrew" : "join.waitEnded");
  }
};

export const progressCheckWaitMs = ({ kind }: JoinShown): number | undefined => {
  switch (kind) {
    case "checking":
      return 0;
    case "unreachable":
    case "waiting":
      return JOIN_CHECK_WAIT_MS;
    default:
      return undefined;
  }
};

export const joinNoticeIsAProblem = (notice: JoinNotice): boolean => {
  switch (notice) {
    case "join.withdrew":
    case "join.waitEnded":
      return false;
    case "join.notACode":
    case "join.codeNotValid":
    case "join.notJustYet":
    case "join.stillWaiting":
    case "join.cantCheck":
    case "common.unreachable":
      return true;
  }
};
