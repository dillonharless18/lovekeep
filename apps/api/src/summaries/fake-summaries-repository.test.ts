import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeFakeSummariesRepository } from "./fake-summaries-repository";
import { describeSummariesRepository, meetingsSummarized } from "./summaries-repository.shared-suite";

describeSummariesRepository("in-memory fake", async () => {
  const meetingsRepository = makeFakeMeetingsRepository();
  for (const meeting of meetingsSummarized) await meetingsRepository.add(meeting);
  const repository = makeFakeSummariesRepository({ meetingsRepository });
  return {
    repository,
    deleteHousehold: async (household) => {
      await repository.deleteFor(household.id);
      await meetingsRepository.deleteFor(household.id);
    },
  };
});
