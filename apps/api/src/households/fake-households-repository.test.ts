import { describeHouseholdsRepository } from "./households-repository.shared-suite";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";

describeHouseholdsRepository("in-memory fake", async () =>
  makeFakeHouseholdsRepository(),
);
