import { makeFakeMeetingsRepository } from "./fake-meetings-repository";
import { describeMeetingsRepository } from "./meetings-repository.shared-suite";

describeMeetingsRepository("in-memory fake", async () => makeFakeMeetingsRepository());
