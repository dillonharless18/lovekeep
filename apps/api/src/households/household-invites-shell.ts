import {
  err,
  readJoinCode,
  type HouseholdInviteErrors,
  type HouseholdInviteView,
  type JoinProgress,
  type NewHouseholdInvite,
  type Result,
  type WaitingJoinId,
} from "@lovekeep/shared";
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
  redeemedWhileSignedIn,
  toHouseholdInviteView,
  waitingJoinFor,
} from "./household-invites-core";
import { makeAccessOwner } from "./access-owner";
import type { HouseholdInvitesRepository, HouseholdsRepository, JoinCodeGenerator } from "./ports";

export type HouseholdInvitesDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly householdInvitesRepository: HouseholdInvitesRepository;
  readonly joinCodeGenerator: JoinCodeGenerator;
  readonly idGenerator: Pick<IdGenerator, "newWaitingJoinId">;
  readonly clock: Clock;
};

const makeRedeem = (deps: HouseholdInvitesDeps) => async (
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

  redeemJoinCodeFor: makeRedeem(deps),

  redeemJoinCodeWhileSignedIn: async (
    identity: Identity,
    typedJoinCode: string,
    isStillSignedIn: () => Promise<boolean>,
  ): Promise<Result<void, HouseholdInviteErrors["redeem"] | "not-signed-in">> => {
    const redeemed = await makeRedeem(deps)(identity, typedJoinCode);
    if (!redeemed.ok) return redeemed;

    const stillSignedIn = await isStillSignedIn().catch(async (lookupFailure: unknown) => {
      await deps.householdInvitesRepository.withdraw(identity).catch(() => undefined);
      throw lookupFailure;
    });
    const kept = redeemedWhileSignedIn(stillSignedIn);
    if (!kept.ok) await deps.householdInvitesRepository.withdraw(identity);
    return kept;
  },

  confirmWaitingJoinFor: async (
    identity: Identity,
    waitingJoinId: WaitingJoinId,
  ): Promise<Result<void, HouseholdInviteErrors["confirm"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");

    const invite = await deps.householdInvitesRepository.findByHousehold(household.id);
    const now = deps.clock.now();
    const confirmable = confirmableInvite(invite, waitingJoinId, now);
    if (!confirmable.ok) return confirmable;

    return afterConfirmedOrRaced(await deps.householdInvitesRepository.confirm(household.id, waitingJoinId, now));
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

  householdData: makeAccessOwner("waitingJoins", deps.householdInvitesRepository.withdraw),
});

export type HouseholdInvites = ReturnType<typeof makeHouseholdInvites>;
