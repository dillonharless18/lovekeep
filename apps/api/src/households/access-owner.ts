import type { Identity } from "../sessions/core";
import { linkedIdentities } from "./core";
import type { HouseholdAccessOwner } from "./ports";

export const makeAccessOwner = (
  module: string,
  endAccessOfOne: (identity: Identity) => Promise<unknown>,
): HouseholdAccessOwner => {
  const endAccessOf = async (identities: readonly Identity[]) => {
    for (const identity of identities) await endAccessOfOne(identity);
  };
  return {
    module,
    deleteHouseholdData: (household) => endAccessOf(linkedIdentities(household)),
    endAccessOf,
  };
};
