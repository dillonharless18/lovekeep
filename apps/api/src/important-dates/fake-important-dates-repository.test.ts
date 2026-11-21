import { makeFakeImportantDatesRepository } from "./fake-important-dates-repository";
import { describeImportantDatesRepository } from "./important-dates-repository.shared-suite";

describeImportantDatesRepository("in-memory fake", async () => makeFakeImportantDatesRepository());
