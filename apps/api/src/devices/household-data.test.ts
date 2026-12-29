import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeDeviceTokensRepository } from "./fake-device-tokens-repository";
import { devicesExportSection, devicesOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "Devices over the in-memory fake",
  async () => {
    const householdsRepository = makeFakeHouseholdsRepository();
    return devicesOwnerSubject({ householdsRepository, deviceTokensRepository: makeFakeDeviceTokensRepository({ householdsRepository }) });
  },
  devicesExportSection,
);
