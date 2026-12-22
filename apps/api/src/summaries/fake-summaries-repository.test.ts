import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeFakeSummariesRepository } from "./fake-summaries-repository";
import { describeSummariesRepository, storeMeetingsBeingSummarized } from "./summaries-repository.shared-suite";

describeSummariesRepository("in-memory fake", async () => {
  const meetingsRepository = makeFakeMeetingsRepository();
  await storeMeetingsBeingSummarized(meetingsRepository);
  return {
    meetingsRepository,
    repository: makeFakeSummariesRepository({ meetingsRepository }),
    deleteHousehold: (household) => meetingsRepository.deleteFor(household.id),
  };
});
