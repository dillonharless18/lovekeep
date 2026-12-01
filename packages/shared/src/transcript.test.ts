import { describe, expect, it } from "vitest";
import { MAX_TRANSCRIPT_LENGTH, Transcript } from "./transcript";

const LONGEST_SEGMENT = 10_000;

describe("Transcript", () => {
  it("reads segments, each labelled with its speaker", () => {
    const transcript = {
      segments: [
        { speaker: "Speaker 1", text: "Should we go to Asheville?" },
        { speaker: "Speaker 2", text: "Yes!" },
      ],
    };
    expect(Transcript.parse(transcript)).toEqual(transcript);
  });

  it("reads text up to the most the longest recording could hold", () => {
    const segments = Array.from({ length: Math.floor(MAX_TRANSCRIPT_LENGTH / LONGEST_SEGMENT) }, () => ({
      speaker: "Speaker 1",
      text: "a".repeat(LONGEST_SEGMENT),
    }));
    expect(Transcript.safeParse({ segments }).success).toBe(true);
  });

  it.each([
    ["a segment without a speaker", { segments: [{ speaker: "", text: "Hello" }] }],
    ["a segment without text", { segments: [{ speaker: "Speaker 1", text: "" }] }],
    ["a control character in a segment", { segments: [{ speaker: "Speaker 1", text: "Hello\u0007 there" }] }],
    ["a bidi override in a speaker label", { segments: [{ speaker: "Speaker‮ 1", text: "Hello" }] }],
    ["a field it doesn't know", { segments: [], audioUrl: "https://audio.invalid" }],
    [
      "more text than the longest recording could hold",
      {
        segments: Array.from({ length: Math.ceil(MAX_TRANSCRIPT_LENGTH / LONGEST_SEGMENT) + 1 }, () => ({
          speaker: "Speaker 1",
          text: "a".repeat(LONGEST_SEGMENT),
        })),
      },
    ],
  ])("refuses %s", (_, input) => {
    expect(Transcript.safeParse(input).success).toBe(false);
  });
});
