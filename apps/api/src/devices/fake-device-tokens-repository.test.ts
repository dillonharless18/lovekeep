import { describeDeviceTokensRepository } from "./device-tokens-repository.shared-suite";
import { makeFakeDeviceTokensRepository } from "./fake-device-tokens-repository";

describeDeviceTokensRepository("in-memory fake", async () => {
  const repository = makeFakeDeviceTokensRepository();
  return { repository, deleteHousehold: async (household) => repository.householdDeleted(household.id) };
});
