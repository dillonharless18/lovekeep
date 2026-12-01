import { makeFakeSummariesRepository } from "./fake-summaries-repository";
import { describeSummariesRepository } from "./summaries-repository.shared-suite";

describeSummariesRepository("in-memory fake", async () => makeFakeSummariesRepository());
