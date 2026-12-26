import {
  ActionItemId,
  DecisionId,
  DeviceToken,
  HOUSEHOLD_INVITES_PER_HOUR,
  MAX_OPEN_TOPICS,
  MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND,
  REDEEMS_PER_HOUR,
  UPLOAD_SLOT_LIFETIME_MS,
  type MeetingId,
} from "@kin/shared";
import { makeFakeKinApi } from "./fake-kin-api";
import { aCodeNobodyMade, alexAndSam, describeKinApi } from "./kin-api.shared-suite";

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

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

describe("a Household invite, as the API answers it", () => {
  const refused = (error: string) => ({ ok: false, error });
  const waiting = { ok: true, value: { status: "waiting" } };
  const notWaiting = { ok: true, value: { status: "not-waiting" } };

  const samIsWaiting = async () => {
    let now = new Date("2026-11-01T09:30:00.000Z");
    const api = makeFakeKinApi({ now: () => now });
    const signIn = async (identityToken: string) => {
      api.registerIdentityToken(identityToken, "apple");
      const signedIn = await api.signIn({ provider: "apple", identityToken });
      if (!signedIn.ok) throw new Error(signedIn.error);
      return signedIn.value.sessionToken;
    };
    const invites = async (inviter: string) => {
      const made = await api.createHouseholdInvite(inviter);
      if (!made.ok) throw new Error(made.error);
      return made.value.joinCode;
    };
    const [alex, jordan, sam] = [await signIn("Alex"), await signIn("Jordan"), await signIn("Sam")];
    await api.setUpHousehold(alex, alexAndSam);
    await api.setUpHousehold(jordan, { ...alexAndSam, yourName: "Jordan", otherMembers: [{ name: "Riley" }] });
    const joinCode = await invites(alex);
    await api.redeemJoinCode(sam, joinCode);
    const shown = await api.getHouseholdInvite(alex);
    if (!shown.ok || !shown.value.waitingJoin) throw new Error("Sam isn't waiting");
    const timePasses = (ms: number) => {
      now = new Date(now.getTime() + ms);
    };
    const inviteExpires = () => timePasses(SEVEN_DAYS_MS);
    return { api, alex, jordan, sam, signIn, invites, joinCode, waitingJoinId: shown.value.waitingJoin.id, timePasses, inviteExpires };
  };

  it("refuses a code someone else is waiting on like one that doesn't work", async () => {
    const { api, signIn, joinCode } = await samIsWaiting();

    expect(await api.redeemJoinCode(await signIn("Robin"), joinCode)).toEqual(refused("join-code-not-valid"));
  });

  it("tells a waiting person nothing about another Household's code, whether live, taken or expired", async () => {
    const { api, alex, jordan, sam, signIn, invites, timePasses } = await samIsWaiting();
    const jordansCode = await invites(jordan);

    expect(await api.redeemJoinCode(sam, jordansCode)).toEqual(refused("already-waiting-to-join"));
    expect(await api.redeemJoinCode(await signIn("Riley"), jordansCode)).toEqual(waiting);
    expect(await api.redeemJoinCode(sam, jordansCode)).toEqual(refused("already-waiting-to-join"));

    timePasses(SEVEN_DAYS_MS - 1);
    expect(await api.redeemJoinCode(sam, await invites(alex))).toEqual(waiting);
    timePasses(1);
    expect(await api.redeemJoinCode(sam, jordansCode)).toEqual(refused("already-waiting-to-join"));
  });

  it("keeps the wait and its time when the joiner redeems again later", async () => {
    const { api, alex, sam, joinCode, timePasses } = await samIsWaiting();
    const firstShown = await api.getHouseholdInvite(alex);
    timePasses(1);

    expect(await api.redeemJoinCode(sam, joinCode)).toEqual(waiting);
    expect(await api.getHouseholdInvite(alex)).toEqual(firstShown);
  });

  it("can't be answered by someone from another Household, even one with an invite of their own", async () => {
    const { api, alex, jordan, invites, waitingJoinId } = await samIsWaiting();
    await invites(jordan);
    const shown = await api.getHouseholdInvite(alex);

    expect(await api.confirmWaitingJoin(jordan, waitingJoinId)).toEqual(refused("no-waiting-join"));
    expect(await api.declineWaitingJoin(jordan, waitingJoinId)).toEqual(refused("no-waiting-join"));
    expect(await api.getHouseholdInvite(alex)).toEqual(shown);
  });

  it("works until 7 days after it's made, then is gone from the inviter's phone and lets nobody wait", async () => {
    const { api, jordan, signIn, invites, timePasses } = await samIsWaiting();
    const joinCode = await invites(jordan);
    const riley = await signIn("Riley");
    const expiresAt = "2026-11-08T09:30:00.000Z";

    timePasses(SEVEN_DAYS_MS - 1);
    expect(await api.getHouseholdInvite(jordan)).toEqual({ ok: true, value: { expiresAt } });
    expect(await api.redeemJoinCode(riley, joinCode)).toEqual(waiting);

    timePasses(1);
    expect(await api.getHouseholdInvite(jordan)).toEqual(refused("no-household-invite"));
    expect(await api.getJoinProgress(riley)).toEqual(notWaiting);
    expect(await api.redeemJoinCode(riley, joinCode)).toEqual(refused("join-code-not-valid"));
  });

  it("lets nobody start waiting once expired, even on a code nobody used", async () => {
    const { api, jordan, signIn, invites, inviteExpires } = await samIsWaiting();
    const joinCode = await invites(jordan);
    inviteExpires();

    expect(await api.redeemJoinCode(await signIn("Riley"), joinCode)).toEqual(refused("join-code-not-valid"));
  });

  it("counts each Member's invites and redeems apart once they share a Household", async () => {
    const { api, alex, sam, waitingJoinId } = await samIsWaiting();
    await api.confirmWaitingJoin(alex, waitingJoinId);

    const alreadyMadeByAlex = 1;
    for (let made = alreadyMadeByAlex; made < HOUSEHOLD_INVITES_PER_HOUR; made += 1) {
      expect(await api.createHouseholdInvite(alex)).toEqual(refused("every-member-linked"));
    }
    expect(await api.createHouseholdInvite(alex)).toEqual(refused("rate-limited"));
    expect(await api.createHouseholdInvite(sam)).toEqual(refused("every-member-linked"));

    for (let redeemed = 0; redeemed < REDEEMS_PER_HOUR; redeemed += 1) {
      expect(await api.redeemJoinCode(alex, aCodeNobodyMade)).toEqual(refused("household-already-set-up"));
    }
    expect(await api.redeemJoinCode(alex, aCodeNobodyMade)).toEqual(refused("rate-limited"));
    expect(await api.redeemJoinCode(sam, aCodeNobodyMade)).toEqual(refused("household-already-set-up"));
  });

  it("can still be cancelled once expired", async () => {
    const { api, alex, inviteExpires } = await samIsWaiting();
    inviteExpires();

    expect(await api.cancelHouseholdInvite(alex)).toEqual({ ok: true, value: undefined });
    expect(await api.cancelHouseholdInvite(alex)).toEqual(refused("no-household-invite"));
  });

  it("once confirmed, ends with the Household for both people and nobody else when one deletes their account", async () => {
    const { api, alex, jordan, sam, waitingJoinId } = await samIsWaiting();
    await api.confirmWaitingJoin(alex, waitingJoinId);
    await api.registerDeviceToken(alex, DeviceToken.parse("ExponentPushToken[alexs-phone]"));
    const started = await api.startMeeting(alex);
    if (!started.ok) throw new Error(started.error);
    await api.recordConsent(alex, started.value.id);
    const slot = await api.requestUploadSlot(alex, started.value.id);
    if (!slot.ok) throw new Error(slot.error);

    await api.deleteHousehold(sam);

    expect(await api.getHousehold(alex)).toEqual(refused("signed-out"));
    expect(api.devicesOf("Alex")).toEqual([]);
    expect(api.receiveUpload(slot.value, 1)).toBe("refused");
    expect(await api.getHousehold(jordan)).toMatchObject({ ok: true, value: { members: [{ name: "Jordan" }, { name: "Riley" }] } });
  });

  it("loses its wait when the joiner's partner in a Household of their own deletes it for both", async () => {
    const { api, alex, sam, signIn, invites, waitingJoinId } = await samIsWaiting();
    await api.setUpHousehold(sam, { ...alexAndSam, yourName: "Sam", otherMembers: [{ name: "Riley" }] });
    const riley = await signIn("Riley");
    expect(await api.redeemJoinCode(riley, await invites(sam))).toEqual(waiting);
    const shown = await api.getHouseholdInvite(sam);
    if (!shown.ok || !shown.value.waitingJoin) throw new Error("Riley isn't waiting");
    expect(await api.confirmWaitingJoin(sam, shown.value.waitingJoin.id)).toEqual({ ok: true, value: undefined });

    await api.deleteHousehold(riley);

    expect(await api.confirmWaitingJoin(alex, waitingJoinId)).toEqual(refused("no-waiting-join"));
  });

  it("once confirmed, hides a Private Topic added after Consent, but counts it towards a full inbox", async () => {
    const { api, alex, sam, waitingJoinId, timePasses } = await samIsWaiting();
    await api.confirmWaitingJoin(alex, waitingJoinId);
    const started = await api.startMeeting(alex);
    if (!started.ok) throw new Error(started.error);
    await api.recordConsent(alex, started.value.id);
    timePasses(1);
    for (let added = 0; added < MAX_OPEN_TOPICS; added += 1) await api.addTopic(alex, { text: "A surprise", private: true });

    expect(await api.listTopics(sam)).toEqual({ ok: true, value: { topics: [] } });
    expect(await api.addTopic(sam, { text: "Daycare costs", private: false })).toEqual(refused("topic-inbox-full"));
  });

  it("once confirmed, shares a Meeting's Summary with both people, and none of it with another Household", async () => {
    const { api, alex, jordan, sam, waitingJoinId } = await samIsWaiting();
    await api.confirmWaitingJoin(alex, waitingJoinId);
    const household = await api.getHousehold(alex);
    const alexsId = household.ok && household.value.members[0]?.id;
    if (!alexsId) throw new Error("Alex should be a Member");
    const lookAtCabins = {
      id: ActionItemId.parse("2a000000-0000-4000-8000-000000000001"),
      text: "Look at cabins",
      owner: { kind: "speaker", speaker: "Speaker 1" },
      dueOn: null,
    } as const;
    const summarizedMeetingOf = async (sessionToken: string, identityToken: string) => {
      const started = await api.startMeeting(sessionToken);
      if (!started.ok) throw new Error(started.error);
      api.summarizeMeeting(identityToken, started.value.id, {
        transcript: { segments: [] },
        decisions: [],
        actionItems: [lookAtCabins],
        memories: [],
      });
      return started.value.id;
    };
    const alexsMeeting = await summarizedMeetingOf(alex, "Alex");
    const jordansMeeting = await summarizedMeetingOf(jordan, "Jordan");

    await api.chooseActionItemOwner(alex, lookAtCabins.id, alexsId);
    await api.markActionItemDone(alex, lookAtCabins.id);

    const alexsSummary = await api.getSummary(alex, alexsMeeting);
    expect(alexsSummary).toMatchObject({ ok: true, value: { actionItems: [{ owner: { kind: "member", memberId: alexsId } }] } });
    expect(await api.getSummary(sam, alexsMeeting)).toEqual(alexsSummary);
    expect(await api.listActionItems(sam)).toEqual({ ok: true, value: { actionItems: [] } });
    expect(await api.listActionItems(jordan)).toEqual({ ok: true, value: { actionItems: [{ ...lookAtCabins, addedByHand: false }] } });
    expect(await api.getSummary(jordan, jordansMeeting)).toMatchObject({ ok: true, value: { actionItems: [lookAtCabins] } });
    expect(await api.exportHousehold(jordan)).toMatchObject({
      ok: true,
      value: { sections: { actionItems: { done: [], chosenOwners: [] } } },
    });
    expect(await api.getMeeting(jordan, alexsMeeting)).toEqual(refused("meeting-not-found"));
  });

  it("once confirmed, keeps a revealed Private Topic visible after its Meeting and when another starts, and hides a newer one until the next Consent", async () => {
    const { api, alex, sam, waitingJoinId, timePasses } = await samIsWaiting();
    await api.confirmWaitingJoin(alex, waitingJoinId);
    const addPrivately = async (text: string) => {
      const added = await api.addTopic(alex, { text, private: true });
      if (!added.ok) throw new Error(added.error);
      return added.value;
    };
    const startMeeting = async () => {
      timePasses(1);
      const started = await api.startMeeting(alex);
      if (!started.ok) throw new Error(started.error);
      timePasses(1);
      return started.value.id;
    };
    const surprise = await addPrivately("Sam's birthday surprise");
    const firstMeeting = await startMeeting();
    const cabins = await addPrivately("Look at cabins");
    expect(await api.listTopics(sam)).toEqual({ ok: true, value: { topics: [] } });
    timePasses(1);
    await api.recordConsent(alex, firstMeeting);
    timePasses(1);
    api.uploadMeeting("Alex", firstMeeting);

    expect(await api.listTopics(sam)).toEqual({ ok: true, value: { topics: [surprise, cabins] } });
    expect(await api.listPastMeetings(sam)).toMatchObject({ ok: true, value: { meetings: [{ id: firstMeeting }] } });

    const edited = { ...surprise, text: "Sam's birthday trip" };
    await api.updateTopic(alex, surprise.id, { text: edited.text });
    const worry = await addPrivately("Feeling stretched at work");
    expect(await api.listTopics(alex)).toEqual({ ok: true, value: { topics: [edited, cabins, worry] } });
    expect(await api.listTopics(sam)).toEqual({ ok: true, value: { topics: [edited, cabins] } });

    const secondMeeting = await startMeeting();
    expect(await api.listTopics(sam)).toEqual({ ok: true, value: { topics: [edited, cabins] } });

    for (const person of [alex, sam]) {
      expect(await api.getAgenda(person)).toMatchObject({ ok: true, value: { sections: [{ topics: [edited, cabins] }, {}] } });
    }

    await api.recordConsent(sam, secondMeeting);
    expect(await api.listTopics(sam)).toEqual({ ok: true, value: { topics: [edited, cabins, worry] } });
  });

  it("can't be redeemed while Kin can't be reached", async () => {
    const { api, jordan, signIn, invites } = await samIsWaiting();
    const joinCode = await invites(jordan);
    const riley = await signIn("Riley");

    api.setUnreachable(new Set(["redeemJoinCode"]));
    expect(await api.redeemJoinCode(riley, joinCode)).toEqual(refused("unreachable"));
    expect(await api.getJoinProgress(riley)).toEqual(notWaiting);

    api.setUnreachable(false);
    expect(await api.redeemJoinCode(riley, joinCode)).toEqual(waiting);
  });

  it("can't be confirmed once expired, but declining still clears it", async () => {
    const { api, alex, waitingJoinId, inviteExpires } = await samIsWaiting();
    inviteExpires();

    expect(await api.confirmWaitingJoin(alex, waitingJoinId)).toEqual(refused("no-waiting-join"));
    expect(await api.declineWaitingJoin(alex, waitingJoinId)).toEqual({ ok: true, value: undefined });
    expect(await api.cancelHouseholdInvite(alex)).toEqual(refused("no-household-invite"));
  });

  it("knows a Member's own Household by its expired code", async () => {
    const { api, alex, joinCode, inviteExpires } = await samIsWaiting();
    inviteExpires();

    expect(await api.redeemJoinCode(alex, joinCode)).toEqual(refused("already-in-this-household"));
  });

  type Waiting = Awaited<ReturnType<typeof samIsWaiting>>;
  it.each([
    ["withdraws", ({ api, sam }: Waiting) => api.withdrawWaitingJoin(sam), refused("no-waiting-join")],
    ["redeems a new code", async ({ api, sam, jordan, invites }: Waiting) => api.redeemJoinCode(sam, await invites(jordan)), waiting],
  ])("clears an expired wait when the joiner %s", async (_, act, answer) => {
    const test = await samIsWaiting();
    test.inviteExpires();

    expect(await act(test)).toEqual(answer);
    expect(await test.api.declineWaitingJoin(test.alex, test.waitingJoinId)).toEqual(refused("no-waiting-join"));
  });
});

describe("a Meeting still in progress three hours after it started, as the API answers it", () => {
  const THREE_HOURS_MS = 3 * 60 * 60_000;
  const alexInAMeeting = async () => {
    let now = new Date("2026-11-01T09:30:00.000Z");
    const api = makeFakeKinApi({ now: () => now });
    api.registerIdentityToken("Alex", "apple");
    const signedIn = await api.signIn({ provider: "apple", identityToken: "Alex" });
    if (!signedIn.ok) throw new Error(signedIn.error);
    const alex = signedIn.value.sessionToken;
    await api.setUpHousehold(alex, alexAndSam);
    const started = await api.startMeeting(alex);
    if (!started.ok) throw new Error(started.error);
    const upload = async (meetingId: MeetingId) => {
      const slot = await api.requestUploadSlot(alex, meetingId);
      if (!slot.ok) throw new Error(slot.error);
      return api.receiveUpload(slot.value, 8);
    };
    const timePasses = (ms: number) => {
      now = new Date(now.getTime() + ms);
    };
    return { api, alex, meetingId: started.value.id, upload, timePasses };
  };

  it("has ended, takes no Consent, isn't a past Meeting, and lets another start", async () => {
    const { api, alex, meetingId, timePasses } = await alexInAMeeting();
    timePasses(THREE_HOURS_MS - 1);
    expect(await api.getMeeting(alex, meetingId)).toMatchObject({ value: { status: "in-progress" } });
    timePasses(1);

    expect(await api.getMeeting(alex, meetingId)).toMatchObject({ value: { status: "ended" } });
    expect(await api.recordConsent(alex, meetingId)).toEqual({ ok: false, error: "meeting-not-in-progress" });
    expect(await api.getAgenda(alex)).toMatchObject({ value: { meeting: { kind: "unscheduled" } } });
    expect(await api.listPastMeetings(alex)).toEqual({ ok: true, value: { meetings: [], nextBefore: null } });
    const next = await api.startMeeting(alex);
    expect(next.ok && next.value.id).not.toBe(meetingId);
  });

  it("stays in progress while an upload slot is open, then takes its late recording beside a newer Meeting", async () => {
    const { api, alex, meetingId, upload, timePasses } = await alexInAMeeting();
    await api.recordConsent(alex, meetingId);
    timePasses(THREE_HOURS_MS - 1);
    await api.requestUploadSlot(alex, meetingId);
    timePasses(1);
    expect(await api.startMeeting(alex)).toMatchObject({ value: { id: meetingId } });
    timePasses(UPLOAD_SLOT_LIFETIME_MS);

    const newer = await api.startMeeting(alex);
    expect(await upload(meetingId)).toBe("stored");

    expect(await api.confirmUpload(alex, meetingId)).toMatchObject({ value: { id: meetingId, status: "uploaded" } });
    expect(await api.startMeeting(alex)).toEqual(newer);
  });
});
