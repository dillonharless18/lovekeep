import type { HouseholdId, JsonValue, MemberChanges, Result } from "@kin/shared";
import type { Identity } from "../sessions/core";
import type { Household } from "./core";

export type HouseholdsRepository = {
  // The Household that has a Member linked to this identity, if any.
  readonly findByIdentity: (identity: Identity) => Promise<Household | undefined>;
  // Stores a new Household, unless one of its identities already belongs to a
  // Member, which can happen when two setups race.
  readonly create: (household: Household) => Promise<Result<void, "identity-already-linked">>;
  // Writes only the values named, of only the Members named, and only where
  // they belong to this Household. Nothing else about any Member changes: no
  // Member is added, removed, moved, reordered, linked or unlinked.
  readonly updateMembers: (
    householdId: HouseholdId,
    writes: readonly MemberChanges[],
  ) => Promise<void>;
  // Deletes the Household and every one of its Members, for real. Deleting
  // one that's already gone does nothing, so a deletion can be retried.
  readonly deleteHousehold: (householdId: HouseholdId) => Promise<void>;
};

// Another module that keeps data belonging to a Household: Sessions now, and
// Topics, Meetings, Memories and the rest as they arrive. Each one hands
// Households one of these, and the composition roots list them all, so a new
// module plugs into deletion and export without changing Households.
export type HouseholdDataOwner = {
  // The module's name, which is also its section's name in the export.
  readonly module: string;
  // Deletes, for real, everything the module keeps for the Household: rows,
  // blobs and scheduled work. Deleting what's already gone does nothing, so a
  // deletion that failed part-way can be run again.
  readonly deleteHouseholdData: (household: Household) => Promise<void>;
  // Everything the module keeps for the Household, as its export section for
  // the Member who asked (`viewer`). The section leaves out whatever is
  // private to another Member, such as their Private Topics. Left out by a
  // module whose data isn't the Household's to keep, such as session tokens.
  readonly exportHouseholdData?: (household: Household, viewer: Identity) => Promise<JsonValue>;
};

// A module that lets people in, which is Sessions. It keeps Household data
// like any other owner, and can also end the access of identities it's given
// directly: once the Household is gone, only the caller can still be found.
export type HouseholdAccessOwner = HouseholdDataOwner & {
  // Ends all access of each identity, on every device. Ending it again, or for
  // an identity with none, does nothing.
  readonly endAccessOf: (identities: readonly Identity[]) => Promise<void>;
};

// Every other module's owner, in the order deletion reaches them: the
// Household itself goes between the two groups.
export type HouseholdDataOwners = {
  // The Household's data: Topics, Meetings, Memories and the rest. Deleted
  // first, in order. Until the Household goes, it can still be found, so if
  // one of these fails, asking again finishes the job.
  readonly beforeHousehold: readonly HouseholdDataOwner[];
  // Whatever lets someone in, which is Sessions. Ended once the Household is
  // gone, for the identities the core decides (householdDeletionFor), so the
  // person stays signed in to retry until there's nothing left to reach.
  readonly afterHousehold: readonly HouseholdAccessOwner[];
};
