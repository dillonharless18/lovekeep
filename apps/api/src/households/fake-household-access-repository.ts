import type { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import type { SessionsRepository } from "../sessions/ports";
import type { TopicsRepository } from "../topics/ports";
import type { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { checkMayLeave } from "./leaving-core";
import type { HouseholdAccessRepository, HouseholdInvitesRepository } from "./ports";

export type FakeHouseholdAccessDeps = {
  readonly householdsRepository: Pick<
    ReturnType<typeof makeFakeHouseholdsRepository>,
    "storedHousehold" | "unlinkAndForgetEmail"
  >;
  readonly householdInvitesRepository: Pick<HouseholdInvitesRepository, "cancel" | "withdraw">;
  readonly topicsRepository: Pick<TopicsRepository, "removeUnrevealedOf">;
  readonly deviceTokensRepository: Pick<ReturnType<typeof makeFakeDeviceTokensRepository>, "unregisterAll">;
  readonly sessionsRepository: Pick<SessionsRepository, "endSessionsOf">;
};

export const makeFakeHouseholdAccessRepository = (deps: FakeHouseholdAccessDeps) => {
  let outage: Error | undefined;

  const repository: HouseholdAccessRepository = {
    leave: async (leaving) => {
      if (outage) throw outage;
      const { householdId, memberId, identity, revealedUpTo } = leaving;
      const mayLeave = checkMayLeave(deps.householdsRepository.storedHousehold(householdId)?.members ?? [], leaving);
      if (!mayLeave.ok) return mayLeave;

      const doneInOneTurn = [
        deps.householdInvitesRepository.cancel(householdId),
        deps.householdInvitesRepository.withdraw(identity),
        deps.deviceTokensRepository.unregisterAll(memberId),
        deps.topicsRepository.removeUnrevealedOf(householdId, { member: memberId, identity, revealedUpTo }),
        deps.householdsRepository.unlinkAndForgetEmail(householdId, memberId),
        deps.sessionsRepository.endSessionsOf(identity),
      ];
      await Promise.all(doneInOneTurn);
      return mayLeave;
    },
  };

  return {
    ...repository,
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
