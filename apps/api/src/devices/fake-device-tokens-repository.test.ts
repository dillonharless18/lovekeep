import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeDeviceTokensRepository } from "./device-tokens-repository.shared-suite";
import { makeFakeDeviceTokensRepository } from "./fake-device-tokens-repository";

describeDeviceTokensRepository("in-memory fake", async (households) => {
  const repository = makeFakeDeviceTokensRepository({ householdsRepository: makeFakeHouseholdsRepository(households) });
  return { repository, deleteHousehold: async (household) => repository.householdDeleted(household.id) };
});
