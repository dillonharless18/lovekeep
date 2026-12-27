import { DeviceToken } from "@lovekeep/shared";
import { makeFakeClock } from "../clock/fake-clock";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import { signedInMemberOfStored } from "../households/household-data-owner.stored-household";
import type { HouseholdsRepository } from "../households/ports";
import type { Identity } from "../sessions/core";
import type { DeviceTokensRepository } from "./ports";
import { makeDevices } from "./shell";

export const devicesExportSection: ExportSectionContract = { empty: [] };

export const devicesOwnerSubject = (repositories: {
  readonly deviceTokensRepository: DeviceTokensRepository;
  readonly householdsRepository: HouseholdsRepository;
}): HouseholdDataOwnerSubject => {
  const { deviceTokensRepository, householdsRepository } = repositories;
  const devices = makeDevices({
    households: householdsRepository,
    deviceTokensRepository,
    clock: makeFakeClock(new Date("2026-11-21T12:00:00.000Z")),
  });

  const registerPhoneOf = async (identity: Identity) => {
    const registered = await devices.registerDeviceFor(
      identity,
      DeviceToken.parse(`ExponentPushToken[${identity.subject}-phone]`),
    );
    if (!registered.ok) throw new Error(registered.error);
  };

  return {
    owner: devices.householdData,
    keepDataFor: async (household) => registerPhoneOf(await signedInMemberOfStored(householdsRepository, household)),
    privateEntries: "none",
    holdsDataFor: async (household) => (await deviceTokensRepository.devicesIn(household.id)).length > 0,
  };
};
