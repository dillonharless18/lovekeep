import { describe, expect, it } from "vitest";
import { MAX_SEGMENT_LENGTH, MAX_TRANSCRIPT_LENGTH, Transcript } from "./transcript";

const SPEAKER = "S";

const segmentsTotalling = (total: number) => {
  const segments: { speaker: string; text: string }[] = [];
  for (let remaining = total; remaining > 0; ) {
    const text = "a".repeat(Math.min(MAX_SEGMENT_LENGTH, remaining - SPEAKER.length));
    segments.push({ speaker: SPEAKER, text });
    remaining -= SPEAKER.length + text.length;
  }
  return segments;
};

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

  it("reads speaker labels and text up to the most the longest recording could hold", () => {
    expect(Transcript.safeParse({ segments: segmentsTotalling(MAX_TRANSCRIPT_LENGTH) }).success).toBe(true);
  });

  it.each([
    ["a segment without a speaker", { segments: [{ speaker: "", text: "Hello" }] }],
    ["a segment without text", { segments: [{ speaker: "Speaker 1", text: "" }] }],
    ["a control character in a segment", { segments: [{ speaker: "Speaker 1", text: "Hello\u0007 there" }] }],
    ["a bidi override in a speaker label", { segments: [{ speaker: "Speaker‮ 1", text: "Hello" }] }],
    ["a field it doesn't know", { segments: [], audioUrl: "https://audio.invalid" }],
    [
      "one character more than the longest recording could hold",
      { segments: segmentsTotalling(MAX_TRANSCRIPT_LENGTH + 1) },
    ],
  ])("refuses %s", (_, input) => {
    expect(Transcript.safeParse(input).success).toBe(false);
  });
});
