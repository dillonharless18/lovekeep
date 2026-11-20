import {
  err,
  ok,
  type HouseholdChanges,
  type HouseholdErrors,
  type HouseholdExport,
  type HouseholdSetup,
  type HouseholdView,
  type Result,
} from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import {
  afterHouseholdCreated,
  householdDeletionFor,
  setUpHousehold,
  toHouseholdExport,
  toHouseholdView,
  updateHousehold,
  type ExportSection,
} from "./core";
import type { HouseholdDataOwners, HouseholdsRepository } from "./ports";

export type HouseholdsDeps = {
  readonly householdsRepository: HouseholdsRepository;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  // Every other module that keeps Household data, as the composition roots
  // list them. Deletion and export reach each one.
  readonly dataOwners: HouseholdDataOwners;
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

  // Deletes the Household and everything every module keeps for it, for real:
  // the Household's data, then the Household, then its Members' sessions.
  // Until the Household goes it can still be found, and until the sessions go
  // the caller is still signed in. A retry after a failure part-way finishes
  // the job: if the Household is already gone, it still ends the caller's own
  // sessions. Other Members' sessions can't be found by then, so only the
  // first attempt ends them (see householdDeletionFor).
  deleteHouseholdFor: async (
    identity: Identity,
  ): Promise<Result<void, HouseholdErrors["delete"]>> => {
    const deletion = householdDeletionFor(
      await deps.householdsRepository.findByIdentity(identity),
      identity,
    );

    if (deletion.household) {
      for (const owner of deps.dataOwners.beforeHousehold) {
        await owner.deleteHouseholdData(deletion.household);
      }
      await deps.householdsRepository.deleteHousehold(deletion.household.id);
    }
    for (const owner of deps.dataOwners.afterHousehold) {
      await owner.endAccessOf(deletion.endAccessOf);
    }
    return deletion.outcome;
  },

  exportHouseholdFor: async (
    identity: Identity,
  ): Promise<Result<HouseholdExport, HouseholdErrors["export"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");

    const sections: ExportSection[] = [];
    const { beforeHousehold, afterHousehold } = deps.dataOwners;
    for (const { module, exportHouseholdData } of [...beforeHousehold, ...afterHousehold]) {
      if (exportHouseholdData) {
        sections.push({ module, data: await exportHouseholdData(household, identity) });
      }
    }
    return ok(toHouseholdExport({ household, exportedAt: deps.clock.now(), sections }));
  },
});

export type Households = ReturnType<typeof makeHouseholds>;
