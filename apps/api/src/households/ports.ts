import type { HouseholdId, JoinCode, JsonValue, LoveLanguages, MemberChanges, MemberId, Result, TimeZone, WaitingJoinId } from "@lovekeep/shared";
import type { Identity } from "../sessions/core";
import type { Household } from "./core";
import type { LeaveConflict, Leaving } from "./leaving-core";
import type {
  ConfirmConflict,
  HouseholdInvite,
  RedeemConflict,
  ReplaceConflict,
  StoredHouseholdInvite,
  WaitingJoin,
} from "./household-invites-core";

export type HouseholdsRepository = {
  readonly findByIdentity: (identity: Identity) => Promise<Household | undefined>;
  readonly findById: (householdId: HouseholdId) => Promise<Household | undefined>;
  readonly existingHouseholdIds: (householdIds: readonly HouseholdId[]) => Promise<readonly HouseholdId[]>;
  readonly create: (household: Household) => Promise<Result<void, "identity-already-linked">>;
  readonly updateMembers: (
    household: Household,
    writes: readonly MemberChanges[],
  ) => Promise<void>;
  readonly setLoveLanguages: (
    household: Household,
    caller: Identity,
    memberId: MemberId,
    loveLanguages: LoveLanguages,
  ) => Promise<Result<void, "household-changed">>;
  readonly setTimeZone: (householdId: HouseholdId, timeZone: TimeZone) => Promise<void>;
  readonly deleteHousehold: (householdId: HouseholdId) => Promise<void>;
};

export type HouseholdInvitesRepository = {
  readonly replace: (
    invite: HouseholdInvite,
    joinCode: JoinCode,
    madeAt: Date,
  ) => Promise<Result<void, ReplaceConflict>>;
  readonly closeToJoiners: (
    householdId: HouseholdId,
    staying: Identity,
    until: Date,
  ) => Promise<Result<void, "other-member-linked">>;
  readonly findByJoinCode: (joinCode: JoinCode) => Promise<StoredHouseholdInvite | undefined>;
  readonly findByHousehold: (householdId: HouseholdId) => Promise<StoredHouseholdInvite | undefined>;
  readonly findByJoiner: (joiner: Identity) => Promise<StoredHouseholdInvite | undefined>;
  readonly cancel: (householdId: HouseholdId) => Promise<Result<void, "no-household-invite">>;
  readonly redeem: (
    joinCode: JoinCode,
    waitingJoin: WaitingJoin,
    sessionToken: string,
  ) => Promise<Result<void, RedeemConflict>>;
  readonly confirm: (
    householdId: HouseholdId,
    waitingJoinId: WaitingJoinId,
    confirmedAt: Date,
  ) => Promise<Result<void, ConfirmConflict>>;
  readonly decline: (
    householdId: HouseholdId,
    waitingJoinId: WaitingJoinId,
  ) => Promise<Result<void, "no-waiting-join">>;
  readonly withdraw: (joiner: Identity) => Promise<Result<void, "no-waiting-join">>;
};

export type HouseholdAccessRepository = {
  readonly leave: (leaving: Leaving) => Promise<Result<void, LeaveConflict>>;
  readonly endAccess: (identity: Identity) => Promise<Result<void, "linked-meanwhile">>;
};

export type JoinCodeGenerator = {
  readonly newJoinCode: () => JoinCode;
};

export type HouseholdTimeZoneFollower = {
  readonly module: string;
  readonly followTimeZone: (household: Household, changedBy: Identity) => Promise<void>;
};

export type HouseholdDataOwner = {
  readonly module: string;
  readonly deleteHouseholdData: (household: Household) => Promise<void>;
  readonly exportHouseholdData?: (household: Household, viewer: Identity) => Promise<JsonValue>;
};
