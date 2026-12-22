import { describeActionItemsRepository } from "./action-items-repository.shared-suite";
import { makeFakeActionItemsRepository } from "./fake-action-items-repository";

describeActionItemsRepository("in-memory fake", async () => makeFakeActionItemsRepository());
