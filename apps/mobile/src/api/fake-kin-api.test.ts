import { makeFakeKinApi } from "./fake-kin-api";
import { describeKinApi } from "./kin-api.shared-suite";

describeKinApi("in-memory fake", async () => {
  const api = makeFakeKinApi();
  api.registerIdentityToken("alex-apple-token");
  return { api, identityToken: "alex-apple-token" };
});
