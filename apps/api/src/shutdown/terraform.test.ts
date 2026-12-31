import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTAINER_STOP_TIMEOUT_SECONDS, LONGEST_DRAIN_SECONDS } from "./core";

const serverTerraform = readFileSync(new URL("../../../../infra/aws/server.tf", import.meta.url), "utf8");

const wholeNumberSetTo = (name: string) => Number(new RegExp(`^\\s*${name}\\s*=\\s*(\\d+)$`, "m").exec(serverTerraform)?.[1]);

const containerSettings = (name: string) =>
  [...serverTerraform.matchAll(new RegExp(`^\\s*\\{ name = "${name}", value = (.+) \\},$`, "gm"))].map(([, value]) => value);

describe("the AWS container's stop settings", () => {
  it("give the container as long to stop as the shutdown plan counts on, and a drain time the API accepts", () => {
    expect(wholeNumberSetTo("stopTimeout")).toBe(CONTAINER_STOP_TIMEOUT_SECONDS);
    expect(wholeNumberSetTo("shutdown_drain_seconds")).toBeLessThanOrEqual(LONGEST_DRAIN_SECONDS);
  });

  it("hand the container that drain time", () => {
    expect(containerSettings("LOVEKEEP_SHUTDOWN_DRAIN_SECONDS")).toEqual(["tostring(local.shutdown_drain_seconds)"]);
  });
});
