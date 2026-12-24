import {
  err,
  type HouseholdInviteErrors,
  type HouseholdInviteView,
  type JoinProgress,
  type NewHouseholdInvite,
  type Result,
  type WaitingJoinId,
} from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import {
  afterConfirmedOrRaced,
  afterCreatedOrRaced,
  afterRedeemedOrRaced,
  afterWithdrawn,
  confirmableInvite,
  createHouseholdInvite,
  joinProgress,
  readJoinCode,
  toHouseholdInviteView,
  waitingJoinFor,
} from "./household-invites-core";
import { linkedIdentities } from "./core";
import type {
  HouseholdAccessOwner,
  HouseholdInvitesRepository,
  HouseholdsRepository,
  JoinCodeGenerator,
} from "./ports";

export type HouseholdInvitesDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly householdInvitesRepository: HouseholdInvitesRepository;
  readonly joinCodeGenerator: JoinCodeGenerator;
  readonly idGenerator: Pick<IdGenerator, "newWaitingJoinId">;
  readonly clock: Clock;
};

const makeWaitingJoinsAccessOwner = (
  householdInvitesRepository: Pick<HouseholdInvitesRepository, "withdraw">,
): HouseholdAccessOwner => {
  const endAccessOf = async (identities: readonly Identity[]) => {
    for (const identity of identities) await householdInvitesRepository.withdraw(identity);
  };
  return {
    module: "waitingJoins",
    deleteHouseholdData: (household) => endAccessOf(linkedIdentities(household)),
    endAccessOf,
  };
};

export const makeHouseholdInvites = (deps: HouseholdInvitesDeps) => ({
  createHouseholdInviteFor: async (
    identity: Identity,
  ): Promise<Result<NewHouseholdInvite, HouseholdInviteErrors["create"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    const created = createHouseholdInvite(household, deps.clock.now());
    if (!created.ok) return created;

    const joinCode = deps.joinCodeGenerator.newJoinCode();
    const stored = await deps.householdInvitesRepository.replace(created.value, joinCode);
    return afterCreatedOrRaced(stored, created.value, joinCode);
  },

  householdInviteFor: async (
    identity: Identity,
  ): Promise<Result<HouseholdInviteView, HouseholdInviteErrors["view"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");
    const invite = await deps.householdInvitesRepository.findByHousehold(household.id);
    return toHouseholdInviteView(invite, deps.clock.now());
  },

  cancelHouseholdInviteFor: async (
    identity: Identity,
  ): Promise<Result<void, HouseholdInviteErrors["cancel"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    return household
      ? deps.householdInvitesRepository.cancel(household.id)
      : err("household-not-set-up");
  },

  redeemJoinCodeFor: async (
    identity: Identity,
    typedJoinCode: string,
  ): Promise<Result<void, HouseholdInviteErrors["redeem"]>> => {
    const read = readJoinCode(typedJoinCode);
    if (!read.ok) return read;

    const waiting = waitingJoinFor({
      existing: await deps.householdsRepository.findByIdentity(identity),
      invite: await deps.householdInvitesRepository.findByJoinCode(read.value),
      alreadyAwaited: await deps.householdInvitesRepository.findByJoiner(identity),
      joiner: identity,
      id: deps.idGenerator.newWaitingJoinId(),
      now: deps.clock.now(),
    });
    if (!waiting.ok) return waiting;

    return afterRedeemedOrRaced(await deps.householdInvitesRepository.redeem(read.value, waiting.value));
  },

  confirmWaitingJoinFor: async (
    identity: Identity,
    waitingJoinId: WaitingJoinId,
  ): Promise<Result<void, HouseholdInviteErrors["confirm"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");

    const invite = await deps.householdInvitesRepository.findByHousehold(household.id);
    const confirmable = confirmableInvite(invite, waitingJoinId, deps.clock.now());
    if (!confirmable.ok) return confirmable;

    return afterConfirmedOrRaced(await deps.householdInvitesRepository.confirm(household.id, waitingJoinId));
  },

  declineWaitingJoinFor: async (
    identity: Identity,
    waitingJoinId: WaitingJoinId,
  ): Promise<Result<void, HouseholdInviteErrors["decline"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    return household
      ? deps.householdInvitesRepository.decline(household.id, waitingJoinId)
      : err("household-not-set-up");
  },

  joinProgressFor: async (identity: Identity): Promise<JoinProgress> => {
    const invite = await deps.householdInvitesRepository.findByJoiner(identity);
    const existing = await deps.householdsRepository.findByIdentity(identity);
    return joinProgress({ existing, invite, joiner: identity, now: deps.clock.now() });
  },

  withdrawWaitingJoinFor: async (identity: Identity): Promise<Result<void, HouseholdInviteErrors["withdraw"]>> => {
    const invite = await deps.householdInvitesRepository.findByJoiner(identity);
    const withdrawn = await deps.householdInvitesRepository.withdraw(identity);
    return afterWithdrawn(withdrawn, invite, deps.clock.now());
  },

  householdData: makeWaitingJoinsAccessOwner(deps.householdInvitesRepository),
});

export type HouseholdInvites = ReturnType<typeof makeHouseholdInvites>;
