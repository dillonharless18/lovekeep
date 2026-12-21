import { makeFakeRemindersRepository } from "./fake-reminders-repository";
import { describeRemindersRepository } from "./reminders-repository.shared-suite";

describeRemindersRepository("in-memory fake", async () => {
  const repository = makeFakeRemindersRepository();
  return {
    repository,
    deleteHousehold: async (household) => repository.householdDeleted(household.id),
    storeUnreadable: async (reminder, part) => repository.storeUnreadable(reminder, part),
  };
});
