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
    uploadThrough: async (slot, audio) => api.receiveUpload(slot, audio.byteLength),
  };
});
