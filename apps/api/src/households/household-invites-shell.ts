import { err, type HouseholdInviteErrors, type Result } from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import {
  afterCreatedOrRaced,
  createHouseholdInvite,
  readJoinCode,
  waitingJoinFor,
  type NewHouseholdInvite,
} from "./household-invites-core";
import type { HouseholdInvitesRepository, HouseholdsRepository, JoinCodeGenerator } from "./ports";

export type HouseholdInvitesDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly householdInvitesRepository: HouseholdInvitesRepository;
  readonly joinCodeGenerator: JoinCodeGenerator;
  readonly idGenerator: Pick<IdGenerator, "newWaitingJoinId">;
  readonly clock: Clock;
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
      joiner: identity,
      id: deps.idGenerator.newWaitingJoinId(),
      now: deps.clock.now(),
    });
    return waiting.ok ? deps.householdInvitesRepository.redeem(read.value, waiting.value) : waiting;
  },
});

export type HouseholdInvites = ReturnType<typeof makeHouseholdInvites>;
