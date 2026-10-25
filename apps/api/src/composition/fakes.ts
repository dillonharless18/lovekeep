import { DEMO_COUPLE_ID } from "@huddle/shared";
import { makeFakeCouplesRepository } from "../couples/fake-couples-repository";
import { makeCouples } from "../couples/shell";
import type { ServerDeps } from "../http/server";

// Every port faked and in memory: local app development and the end-to-end
// smoke test need no Postgres or cloud services.
export const composeWithFakes = (): ServerDeps => ({
  couples: makeCouples({
    couplesRepository: makeFakeCouplesRepository([
      { id: DEMO_COUPLE_ID, members: [{ name: "Alex" }, { name: "Sam" }] },
    ]),
  }),
});
