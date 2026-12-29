import { err, ok } from "@lovekeep/shared";
import type { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import type { SessionsRepository } from "../sessions/ports";
import type { TopicsRepository } from "../topics/ports";
import type { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { isLinkedToAnotherThan } from "./core";
import { checkMayLeave } from "./leaving-core";
import type { HouseholdAccessRepository, HouseholdInvitesRepository } from "./ports";

export type FakeHouseholdAccessDeps = {
  readonly householdsRepository: Pick<
    ReturnType<typeof makeFakeHouseholdsRepository>,
    "storedHousehold" | "isLinkedAnywhere" | "unlinkAndForgetEmail"
  >;
  readonly householdInvitesRepository: Pick<HouseholdInvitesRepository, "cancel" | "withdraw">;
  readonly topicsRepository: Pick<TopicsRepository, "removeUnrevealedOf">;
  readonly deviceTokensRepository: Pick<ReturnType<typeof makeFakeDeviceTokensRepository>, "unregisterAll">;
  readonly sessionsRepository: Pick<SessionsRepository, "endSessionsOf">;
};

export const makeFakeHouseholdAccessRepository = (deps: FakeHouseholdAccessDeps) => {
  let outage: Error | undefined;
  const available = () => {
    if (outage) throw outage;
  };

  const repository: HouseholdAccessRepository = {
    leave: async (leaving) => {
      available();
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
    closeToJoiners: async (householdId, staying) => {
      available();
      const members = deps.householdsRepository.storedHousehold(householdId)?.members ?? [];
      const othersLinked = isLinkedToAnotherThan(members, staying);
      await deps.householdInvitesRepository.cancel(householdId);
      return othersLinked ? err("other-member-linked") : ok(undefined);
    },
    endAccess: async (identity) => {
      available();
      if (deps.householdsRepository.isLinkedAnywhere(identity)) return err("linked-meanwhile");
      const doneInOneTurn = [
        deps.sessionsRepository.endSessionsOf(identity),
        deps.householdInvitesRepository.withdraw(identity),
      ];
      await Promise.all(doneInOneTurn);
      return ok(undefined);
    },
  };

  return {
    ...repository,
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
