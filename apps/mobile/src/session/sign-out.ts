import type { DeviceToken, Result } from "@lovekeep/shared";
import type { SignOutPlan } from "../push/core";
import type { SessionEndedBy, StayProblem, UnregisterDeviceTokenError } from "./core";

export type SignOutPresses = { readonly newest: number; readonly settled: number };

export type SignOutStanding = "newest" | "older" | "replaced" | "late";

export const signOutWaits = ({ newest, settled }: SignOutPresses): boolean => newest > settled;

export const signOutStanding = (press: number, presses: SignOutPresses): SignOutStanding => {
  if (press > presses.settled) return press === presses.newest ? "newest" : "older";
  return signOutWaits(presses) ? "replaced" : "late";
};

export type SignOutFacts = {
  readonly sessionHeld: boolean;
  readonly standing: SignOutStanding;
  readonly recordingStartedSince: boolean;
};

type Ended = { readonly kind: "sign-out"; readonly by: SessionEndedBy };
type Dropped = { readonly kind: "drop" };
type Overtaken = { readonly kind: "overtaken" };
type Stays = { readonly kind: "stay"; readonly problem: StayProblem };

export type BeforeUnregistering = Overtaken | Dropped | Ended | Stays | { readonly kind: "unregister"; readonly token: DeviceToken };

export const beforeUnregistering = (facts: SignOutFacts, plan: Result<SignOutPlan, "unreachable">): BeforeUnregistering => {
  if (!facts.sessionHeld || facts.standing !== "newest") return { kind: "overtaken" };
  if (facts.recordingStartedSince) return { kind: "drop" };
  if (!plan.ok) return { kind: "stay", problem: plan.error };
  return plan.value.kind === "sign-out" ? { kind: "sign-out", by: "person" } : plan.value;
};

export type AfterUnregistering = Overtaken | Dropped | Ended | Stays | { readonly kind: "register-again" };

const answerOf = (unregistered: Result<void, UnregisterDeviceTokenError>): "accepted" | "nobody-signed-in" | StayProblem => {
  if (unregistered.ok) return "accepted";
  switch (unregistered.error) {
    case "signed-out":
    case "household-not-set-up":
      return "nobody-signed-in";
    case "unreachable":
    case "rate-limited":
      return unregistered.error;
  }
};

export const afterUnregistering = (
  facts: SignOutFacts,
  unregistered: Result<void, UnregisterDeviceTokenError>,
): AfterUnregistering => {
  const { sessionHeld, standing, recordingStartedSince } = facts;
  if (!sessionHeld || standing === "replaced") return { kind: "overtaken" };
  const answer = answerOf(unregistered);
  if (answer === "nobody-signed-in") return { kind: "sign-out", by: recordingStartedSince ? "lovekeep" : "person" };
  if (standing === "late") return { kind: "register-again" };
  if (answer === "accepted") return recordingStartedSince ? { kind: "drop" } : { kind: "sign-out", by: "person" };
  return standing === "newest" ? { kind: "stay", problem: answer } : { kind: "overtaken" };
};

const STILL_SIGNED_IN_MESSAGES = {
  "recording-started": "yourData.stillSignedInToRecord",
  "not-carried-out": "yourData.stillSignedInAfterFailure",
} as const;

export type StillSignedInReason = keyof typeof STILL_SIGNED_IN_MESSAGES;

export const stillSignedInMessage = (reason: StillSignedInReason) => STILL_SIGNED_IN_MESSAGES[reason];

export const stillSignedInAfter = (
  step: BeforeUnregistering | AfterUnregistering,
  screen: "on-your-data" | "left",
): StillSignedInReason | undefined => {
  if (step.kind === "drop") return "recording-started";
  return step.kind === "stay" && screen === "left" ? "not-carried-out" : undefined;
};
