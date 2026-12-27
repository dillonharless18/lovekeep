import type { DeviceToken, Result } from "@lovekeep/shared";
import type { SignOutPlan } from "../push/core";
import type { StayProblem, UnregisterDeviceTokenError } from "./core";

export type SignOutPresses = { readonly newest: number; readonly answered: number };

export type SignOutStanding = "newest" | "replaced" | "late";

export const signOutStanding = (press: number, presses: SignOutPresses): SignOutStanding => {
  if (press === presses.newest) return "newest";
  return presses.answered === presses.newest ? "late" : "replaced";
};

export type SignOutFacts = {
  readonly sessionHeld: boolean;
  readonly standing: SignOutStanding;
  readonly recordingStartedSince: boolean;
  readonly remindersOff: boolean;
};

type Ended = { readonly kind: "sign-out"; readonly by: "person" | "lovekeep" };
type Dropped = { readonly kind: "drop"; readonly registerAgain: boolean };
type Overtaken = { readonly kind: "overtaken" };

export type BeforeUnregistering = Overtaken | Dropped | Ended | { readonly kind: "unregister"; readonly token: DeviceToken };

export const beforeUnregistering = (facts: SignOutFacts, plan: SignOutPlan): BeforeUnregistering => {
  if (!facts.sessionHeld || facts.standing !== "newest") return { kind: "overtaken" };
  if (facts.recordingStartedSince) return { kind: "drop", registerAgain: facts.remindersOff };
  return plan.kind === "sign-out" ? { kind: "sign-out", by: "person" } : plan;
};

export type AfterUnregistering =
  | Overtaken
  | Dropped
  | Ended
  | { readonly kind: "register-again" }
  | { readonly kind: "stay"; readonly problem: StayProblem; readonly registerAgain: boolean };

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
  const { sessionHeld, standing, recordingStartedSince, remindersOff } = facts;
  if (!sessionHeld || standing === "replaced") return { kind: "overtaken" };
  const answer = answerOf(unregistered);
  if (answer === "nobody-signed-in") return { kind: "sign-out", by: recordingStartedSince ? "lovekeep" : "person" };
  if (standing === "late") return remindersOff ? { kind: "register-again" } : { kind: "overtaken" };
  if (answer !== "accepted") return { kind: "stay", problem: answer, registerAgain: remindersOff };
  return recordingStartedSince ? { kind: "drop", registerAgain: remindersOff } : { kind: "sign-out", by: "person" };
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
