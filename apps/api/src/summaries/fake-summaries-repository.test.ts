import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeFakeSummariesRepository } from "./fake-summaries-repository";
import { describeSummariesRepository, meetingsSummarized } from "./summaries-repository.shared-suite";

describeSummariesRepository("in-memory fake", async () => {
  const meetingsRepository = makeFakeMeetingsRepository();
  for (const meeting of meetingsSummarized) await meetingsRepository.add(meeting);
  return {
    repository: makeFakeSummariesRepository({ meetingsRepository }),
    deleteHousehold: (household) => meetingsRepository.deleteFor(household.id),
  };
});
