import type { HouseholdInviteErrors } from "@lovekeep/shared";
import type { RequestFailure } from "../session/core";

export type CreateHouseholdInviteError = HouseholdInviteErrors["create"] | RequestFailure | "rate-limited";
export type LoadHouseholdInviteError = HouseholdInviteErrors["view"] | RequestFailure;
export type CancelHouseholdInviteError = HouseholdInviteErrors["cancel"] | RequestFailure;
export type ConfirmWaitingJoinError = HouseholdInviteErrors["confirm"] | RequestFailure;
export type DeclineWaitingJoinError = HouseholdInviteErrors["decline"] | RequestFailure;
export type RedeemJoinCodeError = HouseholdInviteErrors["redeem"] | RequestFailure | "rate-limited";
export type WithdrawWaitingJoinError = HouseholdInviteErrors["withdraw"] | RequestFailure | "rate-limited";

export const JOIN_CHECK_WAIT_MS = 5000;
