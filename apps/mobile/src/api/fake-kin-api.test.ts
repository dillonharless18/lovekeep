import { ActionItemId, DecisionId } from "@kin/shared";
import { makeFakeKinApi } from "./fake-kin-api";
import { describeKinApi } from "./kin-api.shared-suite";

describeKinApi("in-memory fake", async () => {
  const now = () => new Date("2026-11-01T09:30:00.000Z");
  const api = makeFakeKinApi({ now });
  api.registerIdentityToken("alex-apple-token", "apple");
  api.registerIdentityToken("alex-google-token", "google");
  return {
    api,
    now,
    identityTokens: { apple: "alex-apple-token", google: "alex-google-token" },
    uploadMeeting: async (meetingId) => api.uploadMeeting("alex-apple-token", meetingId),
    finishProcessing: async (meetingId) =>
      api.summarizeMeeting("alex-apple-token", meetingId, {
        transcript: { segments: [{ speaker: "Speaker 1", text: "Let's plan a weekend away." }] },
        decisions: [{ id: DecisionId.parse("1a000000-0000-4000-8000-000000000001"), text: "Plan a weekend away" }],
        actionItems: [
          {
            id: ActionItemId.parse("2a000000-0000-4000-8000-000000000001"),
            text: "Look at cabins",
            owner: { kind: "speaker", speaker: "Speaker 1" },
            dueOn: null,
          },
        ],
        memories: [],
      }),
    failProcessing: async (meetingId, reason) => api.failMeeting("alex-apple-token", meetingId, reason),
    holdPastMeetings: async (count) => {
      for (let held = 0; held < count; held += 1) {
        api.holdPastMeeting("alex-apple-token", new Date(Date.UTC(2026, 9, 1 + held, 17)));
      }
    },
    uploadThrough: async (slot, audio) => api.receiveUpload(slot, audio.byteLength),
  };
});
