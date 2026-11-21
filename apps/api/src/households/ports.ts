import type { HouseholdId, JsonValue, MemberChanges, Result } from "@kin/shared";
import type { Identity } from "../sessions/core";
import type { Household } from "./core";

export type HouseholdsRepository = {
  readonly findByIdentity: (identity: Identity) => Promise<Household | undefined>;
  readonly create: (household: Household) => Promise<Result<void, "identity-already-linked">>;
  readonly updateMembers: (
    householdId: HouseholdId,
    writes: readonly MemberChanges[],
  ) => Promise<void>;
  readonly deleteHousehold: (householdId: HouseholdId) => Promise<void>;
};

export type HouseholdDataOwner = {
  readonly module: string;
  readonly deleteHouseholdData: (household: Household) => Promise<void>;
  readonly exportHouseholdData?: (household: Household, viewer: Identity) => Promise<JsonValue>;
};

export type HouseholdAccessOwner = HouseholdDataOwner & {
  readonly endAccessOf: (identities: readonly Identity[]) => Promise<void>;
};

export type HouseholdDataOwners = {
  readonly beforeHousehold: readonly HouseholdDataOwner[];
  readonly afterHousehold: readonly HouseholdAccessOwner[];
};
