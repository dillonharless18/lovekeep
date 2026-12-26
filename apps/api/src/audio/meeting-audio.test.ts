import { HouseholdId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { containerNameOf, householdIdIn } from "./meeting-audio";

const alexAndSamsId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");

describe("householdIdIn", () => {
  it("reads the Household from a container named for it", () => {
    expect(householdIdIn("meeting-audio", containerNameOf("meeting-audio", alexAndSamsId))).toBe(alexAndSamsId);
  });

  it.each([
    ["another prefix", `other-audio-${alexAndSamsId}`],
    ["a suffix that isn't a Household id", "meeting-audio-not-a-household"],
    ["the prefix alone", "meeting-audio-"],
    ["a prefix that only starts the same", `meeting-audios-${alexAndSamsId}`],
  ])("reads no Household from %s", (_, containerName) => {
    expect(householdIdIn("meeting-audio", containerName)).toBeUndefined();
  });
});
