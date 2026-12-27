import {
  err,
  MAX_DEVICE_TOKENS_PER_MEMBER,
  ok,
  type DeviceErrors,
  type DeviceToken,
  type Result,
} from "@lovekeep/shared";
import type { Clock } from "../clock/ports";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { Identity } from "../sessions/core";
import { memberIdOf } from "../households/core";
import { deviceTokensExport } from "./core";
import type { DeviceTokensRepository } from "./ports";

export type DevicesDeps = {
  readonly households: Pick<HouseholdsRepository, "findByIdentity">;
  readonly deviceTokensRepository: DeviceTokensRepository;
  readonly clock: Clock;
};

export const makeDevices = (deps: DevicesDeps) => {
  const repository = deps.deviceTokensRepository;

  const signedInMember = async (identity: Identity) => {
    const household = await deps.households.findByIdentity(identity);
    const memberId = household && memberIdOf(household, identity);
    return household && memberId ? { household, memberId } : undefined;
  };

  return {
    registerDeviceFor: async (
      identity: Identity,
      token: DeviceToken,
    ): Promise<Result<void, DeviceErrors["register"]>> => {
      const member = await signedInMember(identity);
      if (!member) return err("household-not-set-up");

      const registered = await repository.register(member.household, {
        token,
        memberId: member.memberId,
        registeredAt: deps.clock.now(),
      });
      if (!registered.ok) return err("household-not-set-up");
      await repository.keepNewest(member.memberId, MAX_DEVICE_TOKENS_PER_MEMBER);
      return ok(undefined);
    },

    unregisterDeviceFor: async (
      identity: Identity,
      token: DeviceToken,
    ): Promise<Result<void, DeviceErrors["unregister"]>> => {
      const member = await signedInMember(identity);
      if (!member) return err("household-not-set-up");
      await repository.unregister(member.memberId, token);
      return ok(undefined);
    },

    householdData: {
      module: "devices",
      deleteHouseholdData: (household) => repository.deleteFor(household.id),
      exportHouseholdData: async (household, viewer) =>
        deviceTokensExport(await repository.devicesIn(household.id), household, viewer),
    } satisfies HouseholdDataOwner,
  };
};

export type Devices = ReturnType<typeof makeDevices>;
