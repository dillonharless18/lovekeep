import {
  err,
  ok,
  type HouseholdChanges,
  type HouseholdErrors,
  type HouseholdSetup,
  type HouseholdView,
  type Result,
} from "@kin/shared";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import { afterHouseholdCreated, setUpHousehold, toHouseholdView, updateHousehold } from "./core";
import type { HouseholdsRepository } from "./ports";

export type HouseholdsDeps = {
  readonly householdsRepository: HouseholdsRepository;
  readonly idGenerator: IdGenerator;
};

// Every operation works on the signed-in user's own Household, found through
// their identity. No operation takes a Household id, so none can reach another
// Household's data.
export const makeHouseholds = (deps: HouseholdsDeps) => ({
  setUpHousehold: async (
    identity: Identity,
    setup: HouseholdSetup,
  ): Promise<Result<HouseholdView, HouseholdErrors["setUp"]>> => {
    const created = setUpHousehold({
      existing: await deps.householdsRepository.findByIdentity(identity),
      ids: {
        householdId: deps.idGenerator.newHouseholdId(),
        yourMemberId: deps.idGenerator.newMemberId(),
        otherMemberIds: setup.otherMembers.map(() => deps.idGenerator.newMemberId()),
      },
      identity,
      setup,
    });
    if (!created.ok) return created;

    const stored = await deps.householdsRepository.create(created.value);
    return afterHouseholdCreated(stored, created.value, identity);
  },

  getHouseholdFor: async (
    identity: Identity,
  ): Promise<Result<HouseholdView, HouseholdErrors["get"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    return household ? ok(toHouseholdView(household, identity)) : err("household-not-set-up");
  },

  updateHouseholdFor: async (
    identity: Identity,
    changes: HouseholdChanges,
  ): Promise<Result<HouseholdView, HouseholdErrors["update"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");

    const updated = updateHousehold(household, identity, changes);
    if (!updated.ok) return updated;
    await deps.householdsRepository.updateMembers(household.id, updated.value.writes);
    return ok(toHouseholdView(updated.value.household, identity));
  },
});

export type Households = ReturnType<typeof makeHouseholds>;
