import { describe, expect, it } from "vitest";
import { shutdownLine, shutdownPlan } from "./core";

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

describe("shutdownLine", () => {
  it("says how long the API still answers", () => {
    expect(shutdownLine({ drainSeconds: 30 })).toBe("Stop signal received. Answering requests for 30 more seconds, then closing");
  });

  it("says the API is closing when there is no drain time", () => {
    expect(shutdownLine({ drainSeconds: 0 })).toBe("Stop signal received. Closing");
  });
});
