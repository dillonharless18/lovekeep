import type { MeetingAnalysis, Transcript } from "@lovekeep/shared";

export const sampleTranscript: Transcript = {
  segments: [
    { speaker: "Speaker 1", text: "Can we finally plan that weekend in Asheville? Maybe in the spring." },
    { speaker: "Speaker 2", text: "Yes. I'll look at cabins this week." },
    { speaker: "Speaker 1", text: "And I'm worried about how much daycare costs now." },
  ],
};

export const sampleAnalysis: MeetingAnalysis = {
  decisions: [{ text: "Spend a weekend in Asheville in the spring" }],
  actionItems: [{ text: "Look at cabins in Asheville", owner: { kind: "speaker", speaker: "Speaker 2" }, dueOn: null }],
  memories: [
    { text: "Wants a weekend away in Asheville", kind: "intention" },
    { text: "Worried about daycare costs", kind: "concern" },
  ],
};
