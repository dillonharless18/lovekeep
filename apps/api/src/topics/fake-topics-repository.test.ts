import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeTopicsRepository } from "./fake-topics-repository";
import { describeTopicsRepository } from "./topics-repository.shared-suite";

describeTopicsRepository("in-memory fake", async (households) =>
  makeFakeTopicsRepository({ householdsRepository: makeFakeHouseholdsRepository(households) }),
);
