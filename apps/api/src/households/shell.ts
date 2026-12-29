import {
  err,
  ok,
  type HouseholdChanges,
  type HouseholdErrors,
  type HouseholdExport,
  type HouseholdSetup,
  type HouseholdView,
  type Result,
} from "@lovekeep/shared";
import type { Clock } from "../clock/ports";
import type { IdGenerator } from "../ids/ports";
import type { MeetingsRepository } from "../meetings/ports";
import type { Identity } from "../sessions/core";
import {
  afterHouseholdStoredOrRaced,
  householdDeletionFor,
  setUpHousehold,
  toHouseholdExport,
  toHouseholdView,
  updateHousehold,
  type ExportSection,
} from "./core";
import { afterLeftOrRefused, leaving } from "./leaving-core";
import type { HouseholdAccessRepository, HouseholdDataOwners, HouseholdsRepository, HouseholdTimeZoneFollower } from "./ports";

export type HouseholdsDeps = {
  readonly householdsRepository: HouseholdsRepository;
  readonly householdAccessRepository: HouseholdAccessRepository;
  readonly meetingsRepository: Pick<MeetingsRepository, "latestConsentedFor">;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly dataOwners: HouseholdDataOwners;
  readonly timeZoneFollowers: readonly HouseholdTimeZoneFollower[];
};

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
    return afterHouseholdStoredOrRaced(stored, created.value, identity);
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
    const { writes, timeZoneWrite, timeZoneSet } = updated.value;
    await deps.householdsRepository.updateMembers(household, writes);
    if (timeZoneWrite) await deps.householdsRepository.setTimeZone(household.id, timeZoneWrite);
    if (timeZoneSet) {
      for (const follower of deps.timeZoneFollowers) {
        await follower.followTimeZone(updated.value.household, identity);
      }
    }
    return ok(toHouseholdView(updated.value.household, identity));
  },

  leaveHouseholdFor: async (identity: Identity): Promise<Result<void, HouseholdErrors["leave"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");

    const latestConsentedMeeting = await deps.meetingsRepository.latestConsentedFor(household.id);
    const left = await deps.householdAccessRepository.leave(leaving({ household, identity, latestConsentedMeeting }));
    return afterLeftOrRefused(left);
  },

  deleteHouseholdFor: async (
    identity: Identity,
  ): Promise<Result<void, HouseholdErrors["delete"]>> => {
    const deletion = householdDeletionFor(await deps.householdsRepository.findByIdentity(identity), identity);
    if (!deletion.ok) return deletion;
    const { household, endAccessOf, outcome } = deletion.value;

    if (household) {
      for (const owner of deps.dataOwners.beforeHousehold) await owner.deleteHouseholdData(household);
      await deps.householdsRepository.deleteHousehold(household.id);
    }
    for (const owner of deps.dataOwners.afterHousehold) await owner.endAccessOf(endAccessOf);
    return outcome;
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
