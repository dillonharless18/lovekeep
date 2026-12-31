import { describe, expect, it } from "vitest";
import { shutdownPlan } from "./core";

describe("shutdownPlan", () => {
  it("stops the timers, keeps serving for the drain time, then closes within 20 seconds", () => {
    expect(shutdownPlan({ drainSeconds: 30 })).toEqual([
      { kind: "stop-timers" },
      { kind: "keep-serving", forMs: 30_000 },
      { kind: "close", withinMs: 20_000 },
    ]);
  });

  it("closes at once when there is no drain time", () => {
    expect(shutdownPlan({ drainSeconds: 0 })).toEqual([{ kind: "stop-timers" }, { kind: "close", withinMs: 20_000 }]);
  });
});
