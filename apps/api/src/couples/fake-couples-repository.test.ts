import { describeCouplesRepository } from "./couples-repository.shared-suite";
import { makeFakeCouplesRepository } from "./fake-couples-repository";

describeCouplesRepository("in-memory fake", async () =>
  makeFakeCouplesRepository(),
);
