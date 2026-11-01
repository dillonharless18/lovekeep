import { makeFakeSessionsRepository } from "./fake-sessions-repository";
import { describeSessionsRepository } from "./sessions-repository.shared-suite";

describeSessionsRepository("in-memory fake", async () =>
  makeFakeSessionsRepository(),
);
