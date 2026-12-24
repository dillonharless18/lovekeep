import { ActionItemId, DecisionId, MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND } from "@kin/shared";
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

it("refuses another ActionItem once it stores as many as the API does, even with every one done", async () => {
  const api = makeFakeKinApi();
  api.registerIdentityToken("alex-apple-token", "apple");
  const signedIn = await api.signIn({ provider: "apple", identityToken: "alex-apple-token" });
  if (!signedIn.ok) throw new Error(signedIn.error);
  const { sessionToken } = signedIn.value;
  const household = await api.setUpHousehold(sessionToken, {
    yourName: "Alex",
    otherMembers: [{ name: "Sam" }],
    language: "en",
    timeZone: "America/New_York",
  });
  const you = household.ok && household.value.members.find((member) => member.you);
  if (!you) throw new Error("Alex wasn't set up");
  const callTheInsurer = { text: "Call the insurer", owner: you.id, dueOn: null };

  for (let stored = 0; stored < MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND; stored += 1) {
    const added = await api.addActionItem(sessionToken, callTheInsurer);
    if (!added.ok) throw new Error(added.error);
    await api.markActionItemDone(sessionToken, added.value.id);
  }

  expect(await api.listActionItems(sessionToken)).toEqual({ ok: true, value: { actionItems: [] } });
  expect(await api.addActionItem(sessionToken, callTheInsurer)).toEqual({
    ok: false,
    error: "too-many-action-items-added-by-hand",
  });
});

it("keeps a person waiting for one Household at a time", async () => {
  const api = makeFakeKinApi();
  const signIn = async (identityToken: string) => {
    api.registerIdentityToken(identityToken, "apple");
    const signedIn = await api.signIn({ provider: "apple", identityToken });
    if (!signedIn.ok) throw new Error(signedIn.error);
    return signedIn.value.sessionToken;
  };
  const codeFrom = async (yourName: string) => {
    const sessionToken = await signIn(`${yourName}-token`);
    await api.setUpHousehold(sessionToken, { yourName, otherMembers: [{ name: "Sam" }], language: "en", timeZone: "America/New_York" });
    const invite = await api.createHouseholdInvite(sessionToken);
    if (!invite.ok) throw new Error(invite.error);
    return invite.value.joinCode;
  };
  const sam = await signIn("sam-token");
  await api.redeemJoinCode(sam, await codeFrom("Alex"));

  expect(await api.redeemJoinCode(sam, await codeFrom("Jordan"))).toEqual({ ok: false, error: "already-waiting-to-join" });
});
