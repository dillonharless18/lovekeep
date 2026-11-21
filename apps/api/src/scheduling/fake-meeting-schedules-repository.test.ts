import { makeFakeMeetingSchedulesRepository } from "./fake-meeting-schedules-repository";
import { describeMeetingSchedulesRepository } from "./meeting-schedules-repository.shared-suite";

describeMeetingSchedulesRepository("in-memory fake", async () => {
  const repository = makeFakeMeetingSchedulesRepository();
  return { repository, deleteHousehold: async (householdId) => repository.householdDeleted(householdId) };
});
