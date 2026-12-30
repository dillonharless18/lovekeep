import { describe, expect, it } from "vitest";
import { markerMatchOf } from "./s3-marker";

describe("whether stored audio belongs to its Household's marker", () => {
  it.each([
    ["current", "both have the same id", { markerId: "a" }, { markerId: "a" }],
    ["from-another-marker", "their ids differ", { markerId: "a" }, { markerId: "b" }],
    ["from-another-marker", "the marker is gone", { markerId: "a" }, undefined],
    ["unknown", "the audio has no id", { markerId: undefined }, { markerId: "a" }],
    ["unknown", "the audio has no id and the marker is gone", { markerId: undefined }, undefined],
    ["unknown", "the marker has no id", { markerId: "a" }, { markerId: undefined }],
    ["unknown", "neither has an id", { markerId: undefined }, { markerId: undefined }],
  ])("is %s when %s", (match, _, audio, marker) => {
    expect(markerMatchOf(audio, marker)).toBe(match);
  });
});
