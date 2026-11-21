import { makeFakeRemindersRepository } from "./fake-reminders-repository";
import { describeRemindersRepository } from "./reminders-repository.shared-suite";

describeRemindersRepository("in-memory fake", async () => makeFakeRemindersRepository());
