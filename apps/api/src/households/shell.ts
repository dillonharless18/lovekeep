import {
  err,
  ok,
  type HouseholdChanges,
  type HouseholdErrors,
  type HouseholdExport,
  type HouseholdSetup,
  type HouseholdView,
  type LoveLanguages,
  type MemberId,
  type Result,
} from "@lovekeep/shared";
import type { Clock } from "../clock/ports";
import type { IdGenerator } from "../ids/ports";
import type { MeetingsRepository } from "../meetings/ports";
import type { Identity } from "../sessions/core";
import {
  afterHouseholdStoredOrRaced,
  householdDeletionFor,
  setLoveLanguages,
  setUpHousehold,
  toHouseholdExport,
  toHouseholdView,
  updateHousehold,
  type ExportSection,
  type Household,
} from "./core";
import { closedToJoinersUntil } from "./household-invites-core";
import { afterLeftOrRefused, afterLinkedWhileDeleting, leaving } from "./leaving-core";
import type {
  HouseholdAccessRepository,
  HouseholdDataOwner,
  HouseholdInvitesRepository,
  HouseholdsRepository,
  HouseholdTimeZoneFollower,
} from "./ports";

export type HouseholdsDeps = {
  readonly householdsRepository: HouseholdsRepository;
  readonly householdAccessRepository: HouseholdAccessRepository;
  readonly householdInvitesRepository: Pick<HouseholdInvitesRepository, "closeToJoiners">;
  readonly meetingsRepository: Pick<MeetingsRepository, "latestConsentedFor">;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly dataOwners: readonly HouseholdDataOwner[];
  readonly timeZoneFollowers: readonly HouseholdTimeZoneFollower[];
};

const leaveHousehold = (deps: HouseholdsDeps) => async (
  identity: Identity,
): Promise<Result<void, HouseholdErrors["leave"]>> => {
  const household = await deps.householdsRepository.findByIdentity(identity);
  if (!household) return err("household-not-set-up");

  const latestConsentedMeeting = await deps.meetingsRepository.latestConsentedFor(household.id);
  const left = await deps.householdAccessRepository.leave(leaving({ household, identity, latestConsentedMeeting }));
  return afterLeftOrRefused(left);
};

const eraseWhileClosedToJoiners = (deps: HouseholdsDeps) => async (
  household: Household,
  identity: Identity,
): Promise<Result<void, "other-member-linked">> => {
  const erasures = [
    ...deps.dataOwners.map((owner) => () => owner.deleteHouseholdData(household)),
    () => deps.householdsRepository.deleteHousehold(household.id),
  ];
  for (const erase of erasures) {
    const until = closedToJoinersUntil(deps.clock.now());
    const closed = await deps.householdInvitesRepository.closeToJoiners(household.id, identity, until);
    if (!closed.ok) return closed;
    await erase();
  }
  return ok(undefined);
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

  setLoveLanguagesFor: async (
    identity: Identity,
    memberId: MemberId,
    loveLanguages: LoveLanguages,
  ): Promise<Result<HouseholdView, HouseholdErrors["setLoveLanguages"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");

    const changed = setLoveLanguages(household, identity, memberId, loveLanguages);
    if (!changed.ok) return changed;
    const stored = await deps.householdsRepository.setLoveLanguages(household, identity, memberId, loveLanguages);
    return stored.ok ? ok(toHouseholdView(changed.value, identity)) : stored;
  },

  leaveHouseholdFor: leaveHousehold(deps),

  deleteHouseholdFor: async (
    identity: Identity,
  ): Promise<Result<void, HouseholdErrors["delete"]>> => {
    const deletion = householdDeletionFor(await deps.householdsRepository.findByIdentity(identity), identity);
    if (!deletion.ok) return deletion;
    const { household, outcome } = deletion.value;

    const erased = household ? await eraseWhileClosedToJoiners(deps)(household, identity) : ok(undefined);
    if (!erased.ok) return erased;
    const ended = await deps.householdAccessRepository.endAccess(identity);
    return ended.ok ? outcome : afterLinkedWhileDeleting(await leaveHousehold(deps)(identity), outcome);
  },

  exportHouseholdFor: async (
    identity: Identity,
  ): Promise<Result<HouseholdExport, HouseholdErrors["export"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");

    const sections: ExportSection[] = [];
    for (const { module, exportHouseholdData } of deps.dataOwners) {
      if (exportHouseholdData) {
        sections.push({ module, data: await exportHouseholdData(household, identity) });
      }
    }
    return ok(toHouseholdExport({ household, exportedAt: deps.clock.now(), sections }));
  },
});

export type Households = ReturnType<typeof makeHouseholds>;
