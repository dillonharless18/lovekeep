import { describe, expect, it } from "vitest";
import { startContainer } from "./start-container";

const portsNotBound = (afterMs: number) =>
  new Error(`Timed out after ${afterMs}ms while waiting for container ports to be bound to the host`);

const startingWith = async (...outcomes: readonly (Error | "started")[]) => {
  const printed: string[] = [];
  let starts = 0;
  const start = async () => {
    const outcome = outcomes[starts++];
    if (outcome instanceof Error) throw outcome;
    return outcome;
  };
  const result = await startContainer("Postgres", start, (line) => printed.push(line)).catch((error: unknown) => error);
  return { result, starts, printed };
};

describe("starting a container the tests share", () => {
  it("starts it again when its ports weren't bound in time, printing a line each time", async () => {
    expect(await startingWith(portsNotBound(30_000), portsNotBound(30_000), "started")).toEqual({
      result: "started",
      starts: 3,
      printed: [
        "Postgres: Timed out after 30000ms while waiting for container ports to be bound to the host. Making start 2 of 3.",
        "Postgres: Timed out after 30000ms while waiting for container ports to be bound to the host. Making start 3 of 3.",
      ],
    });
  });

  it("gives up after the third start, with that start's error", async () => {
    const last = portsNotBound(30_003);

    const { result, starts, printed } = await startingWith(portsNotBound(30_001), portsNotBound(30_002), last, "started");

    expect(result).toBe(last);
    expect([starts, printed.length]).toEqual([3, 2]);
  });

  it.each([
    "Port 5432 not bound after 120000ms",
    "Health check failed: Timed out after 30000ms while waiting for container ports to be bound to the host",
  ])("passes on any other error at once: %s", async (message) => {
    const other = new Error(message);

    expect(await startingWith(other, "started")).toEqual({ result: other, starts: 1, printed: [] });
  });
});
