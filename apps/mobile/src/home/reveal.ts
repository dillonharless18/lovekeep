import type { MeetingErrors, Result } from "@lovekeep/shared";
import type { RequestFailure } from "../session/core";
import type { LeadingAction } from "./core";

export type RevealPrivateTopicsError = MeetingErrors["revealPrivateTopics"] | RequestFailure;

export type RevealOutcome = { readonly kind: "revealed" } | { readonly kind: "not-revealed"; readonly problem: "home.revealTooLate" | "common.unreachable" };

export const offersReveal = ({ action, partnerLinked }: { readonly action: LeadingAction; readonly partnerLinked: boolean }): boolean =>
  partnerLinked && action.kind === "held-elsewhere" && action.held.kind === "partners-phone";

export const afterReveal = (result: Result<void, RevealPrivateTopicsError>): RevealOutcome | undefined => {
  if (result.ok) return { kind: "revealed" };
  switch (result.error) {
    case "meeting-not-in-progress":
    case "meeting-not-found":
      return { kind: "not-revealed", problem: "home.revealTooLate" };
    case "unreachable":
      return { kind: "not-revealed", problem: "common.unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};
