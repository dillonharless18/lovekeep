import { makeFakeKinApi } from "./fake-kin-api";
import { describeKinApi } from "./kin-api.shared-suite";

describeKinApi(
  "in-memory fake",
  async () => {
    const api = makeFakeKinApi();
    api.registerIdentityToken("alex-apple-token", "apple");
    api.registerIdentityToken("alex-google-token", "google");
    return {
      api,
      identityTokens: { apple: "alex-apple-token", google: "alex-google-token" },
      uploadMeeting: async (meetingId) => api.uploadMeeting("alex-apple-token", meetingId),
    };
  },
  { uploadsMeetings: true },
);
