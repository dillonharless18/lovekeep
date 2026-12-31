import {
  ActionItemId,
  addDays,
  DeviceToken,
  err,
  EXPORTS_PER_MINUTE,
  HOUSEHOLD_EDITS_PER_MINUTE,
  HOUSEHOLD_INVITES_PER_HOUR,
  ImportantDateId,
  MAX_IMPORTANT_DATES,
  MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND,
  MAX_AUDIO_BYTES,
  MAX_MEETINGS_PER_DAY,
  MAX_OPEN_TOPICS,
  MAX_PROCESSING_ATTEMPTS,
  PAST_MEETINGS_PAGE_SIZE,
  REDEEMS_PER_HOUR,
  WaitingJoinId,
  WAITING_JOIN_WITHDRAWALS_PER_HOUR,
  MeetingId,
  MemberId,
  todayFor,
  TopicId,
  UPLOAD_SLOT_LIFETIME_MS,
  type HouseholdSetup,
  type IdentityProvider,
  type LoveLanguages,
  type ProcessingFailureReason,
  type TopicView,
  type UploadSlotRequest,
  type UploadSlotView,
} from "@lovekeep/shared";
import type { LovekeepApi } from "./ports";

export type LovekeepApiSubject = {
  readonly api: LovekeepApi;
  readonly onAnotherPhone: LovekeepApi;
  readonly now: () => Date;
  readonly timePasses?: (ms: number) => void;
  readonly setSubscribed?: (subscribed: boolean) => void;
  readonly identityTokens: Readonly<Record<IdentityProvider, string>>;
  readonly stop?: () => Promise<void>;
  readonly uploadMeeting?: (meetingId: MeetingId) => Promise<void>;
  readonly finishProcessing?: (meetingId: MeetingId) => Promise<void>;
  readonly failProcessing?: (meetingId: MeetingId, reason: ProcessingFailureReason) => Promise<void>;
  readonly untranscribableAudio?: Uint8Array;
  readonly holdPastMeetings?: (count: number) => Promise<void>;
  readonly uploadThrough: (slot: UploadSlotView, audio: Uint8Array) => Promise<"stored" | "refused">;
};

const someAudio = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);

export const alexAndSam: HouseholdSetup = {
  yourName: "Alex",
  otherMembers: [{ name: "Sam", email: "sam@example.com" }],
  language: "en",
  timeZone: "America/New_York",
};

export const someTopicId =TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");
export const someImportantDateId = ImportantDateId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");
export const someActionItemId = ActionItemId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");
export const someMemberId = MemberId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");
export const someWaitingJoinId = WaitingJoinId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");
export const aCodeNobodyMade = "ZZZZZ-ZZZZZ";
const notAJoinCode = "sam@example.com";
const LONGEST_TEXT_THE_API_READS = 64;
export const someMeetingId = MeetingId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");

const momsBirthday = { kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 } as const;
const wedding = { kind: "anniversary", title: "Wedding", month: 6, day: 12, leadTimeDays: 14, year: 2019 } as const;

export const describeLovekeepApi = (
  name: string,
  makeSubject: () => Promise<LovekeepApiSubject>,
  options: { readonly requestsPerMinute?: number } = {},
) => {
  describe(`LovekeepApi: ${name}`, () => {
    let subject: LovekeepApiSubject;
    beforeEach(async () => {
      subject = await makeSubject();
    });
    afterEach(async () => {
      await subject?.stop?.();
    });

    const untilTheClockMoves = async () => {
      const before = subject.now().getTime();
      subject.timePasses?.(1);
      while (subject.now().getTime() <= before) await new Promise((resolve) => setTimeout(resolve, 1));
    };

    const signIn = async (provider: IdentityProvider = "apple") => {
      const signedIn = await subject.api.signIn({
        provider,
        identityToken: subject.identityTokens[provider],
      });
      if (!signedIn.ok) throw new Error(`sign-in failed: ${signedIn.error}`);
      return signedIn.value.sessionToken;
    };

    it("refuses an identity token it doesn't accept", async () => {
      expect(
        await subject.api.signIn({ provider: "apple", identityToken: "forged" }),
      ).toEqual({ ok: false, error: "invalid-identity-token" });
    });

    it("refuses an Apple identity token presented as Google's", async () => {
      expect(
        await subject.api.signIn({ provider: "google", identityToken: subject.identityTokens.apple }),
      ).toEqual({ ok: false, error: "invalid-identity-token" });
    });

    it("finds the same Household when the same Google account signs in again", async () => {
      const setUp = await subject.api.setUpHousehold(await signIn("google"), alexAndSam);

      expect(await subject.api.getHousehold(await signIn("google"))).toEqual(setUp);
    });

    it("treats a session token it never issued as signed out", async () => {
      expect(await subject.api.getHousehold("made-up")).toEqual({
        ok: false,
        error: "signed-out",
      });
    });

    it("has no Household for a new sign-in", async () => {
      expect(await subject.api.getHousehold(await signIn())).toEqual({
        ok: false,
        error: "household-not-set-up",
      });
    });

    it("sets up the Household with the caller as the linked you", async () => {
      const sessionToken = await signIn();

      const created = await subject.api.setUpHousehold(sessionToken, alexAndSam);

      expect(created.ok && created.value.members).toMatchObject([
        { name: "Alex", linked: true, you: true },
        { name: "Sam", email: "sam@example.com", linked: false, you: false },
      ]);
      expect(created.ok && created.value.timeZone).toBe("America/New_York");
      expect(await subject.api.getHousehold(sessionToken)).toEqual(created);
    });

    it("keeps the Household's zone in the spelling the phone sent", async () => {
      const sessionToken = await signIn();

      await subject.api.setUpHousehold(sessionToken, { ...alexAndSam, timeZone: "Asia/Ho_Chi_Minh" });

      const loaded = await subject.api.getHousehold(sessionToken);
      expect(loaded.ok && loaded.value.timeZone).toBe("Asia/Ho_Chi_Minh");
    });

    it("sets up a Household of three, keeping the Members' order", async () => {
      const sessionToken = await signIn();

      const created = await subject.api.setUpHousehold(sessionToken, {
        ...alexAndSam,
        otherMembers: [{ name: "Sam" }, { name: "Robin" }],
      });

      expect(created.ok && created.value.members.map(({ name }) => name)).toEqual([
        "Alex",
        "Sam",
        "Robin",
      ]);
      expect(await subject.api.getHousehold(sessionToken)).toEqual(created);
    });

    it("refuses a second setup", async () => {
      const sessionToken = await signIn();
      await subject.api.setUpHousehold(sessionToken, alexAndSam);

      expect(await subject.api.setUpHousehold(sessionToken, alexAndSam)).toEqual({
        ok: false,
        error: "household-already-set-up",
      });
    });

    const setUpAlexAndSam = async (sessionToken: string) => {
      const created = await subject.api.setUpHousehold(sessionToken, alexAndSam);
      if (!created.ok) throw new Error(`setup failed: ${created.error}`);
      const [alex, sam] = created.value.members;
      if (!alex || !sam) throw new Error("setup returned fewer than two Members");
      return { alex, sam };
    };

    it("edits names, keeps what isn't changed, and removes the email on null", async () => {
      const sessionToken = await signIn();
      const { alex, sam } = await setUpAlexAndSam(sessionToken);

      await subject.api.updateHousehold(sessionToken, {
        members: [{ id: alex.id, name: "Alexandra" }],
      });
      const updated = await subject.api.updateHousehold(sessionToken, {
        members: [{ id: sam.id, email: null }],
      });

      expect(updated.ok && updated.value.members).toEqual([
        expect.objectContaining({ name: "Alexandra", you: true }),
        expect.not.objectContaining({ email: expect.anything() }),
      ]);
      expect(updated.ok && updated.value.members[1]?.name).toBe("Sam");
    });

    it("refuses an edit to a Member outside the Household", async () => {
      const sessionToken = await signIn();
      const { alex } = await setUpAlexAndSam(sessionToken);

      expect(
        await subject.api.updateHousehold(sessionToken, {
          members: [
            { id: alex.id, name: "Alexandra" },
            { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Robin" },
          ],
        }),
      ).toEqual({ ok: false, error: "member-not-in-household" });
      const loaded = await subject.api.getHousehold(sessionToken);
      expect(loaded.ok && loaded.value.members[0]?.name).toBe("Alex");
    });

    describe("setting a Member's Love languages", () => {
      const refused = (error: string) => ({ ok: false, error });

      it("keeps your own and an unlinked partner's, in order, in the Household and its export, until they're cleared", async () => {
        const sessionToken = await signIn();
        const { alex, sam } = await setUpAlexAndSam(sessionToken);

        await subject.api.setLoveLanguages(sessionToken, alex.id, ["quality-time", "acts-of-service"]);
        const set = await subject.api.setLoveLanguages(sessionToken, sam.id, ["receiving-gifts"]);

        const members = [{ name: "Alex", loveLanguages: ["quality-time", "acts-of-service"] }, { name: "Sam", loveLanguages: ["receiving-gifts"] }];
        expect(set).toMatchObject({ ok: true, value: { members } });
        expect(await subject.api.getHousehold(sessionToken)).toEqual(set);
        expect(await subject.api.exportHousehold(sessionToken)).toMatchObject({ ok: true, value: { household: { members } } });

        expect(await subject.api.setLoveLanguages(sessionToken, alex.id, [])).toMatchObject({
          ok: true,
          value: { members: [{ loveLanguages: [] }, { loveLanguages: ["receiving-gifts"] }] },
        });
      });

      it("refuses a Member outside the Household, anyone without one, and a session token it never issued", async () => {
        const sessionToken = await signIn();

        expect(await subject.api.setLoveLanguages(sessionToken, someMemberId, [])).toEqual(refused("household-not-set-up"));
        await setUpAlexAndSam(sessionToken);

        expect(await subject.api.setLoveLanguages(sessionToken, someMemberId, [])).toEqual(refused("member-not-in-household"));
        expect(await subject.api.setLoveLanguages("made-up", someMemberId, [])).toEqual(refused("signed-out"));
      });

      it.each<[string, LoveLanguages]>([
        ["the same one twice", ["quality-time", "quality-time"]],
        ["three", ["quality-time", "acts-of-service", "physical-touch"]],
      ])("can't set %s, and keeps what was set", async (_, choice) => {
        const sessionToken = await signIn();
        const { alex } = await setUpAlexAndSam(sessionToken);
        const set = await subject.api.setLoveLanguages(sessionToken, alex.id, ["receiving-gifts"]);

        expect(await subject.api.setLoveLanguages(sessionToken, alex.id, choice)).toEqual(refused("unreachable"));
        expect(await subject.api.getHousehold(sessionToken)).toEqual(set);
      });

      it("refuses more changes to the Household than a minute allows, names included", async () => {
        const sessionToken = await signIn();
        const { alex } = await setUpAlexAndSam(sessionToken);
        await subject.api.updateHousehold(sessionToken, { members: [{ id: alex.id, name: "Alexandra" }] });
        for (let i = 0; i < HOUSEHOLD_EDITS_PER_MINUTE - 1; i++) {
          expect((await subject.api.setLoveLanguages(sessionToken, alex.id, ["quality-time"])).ok).toBe(true);
        }

        expect(await subject.api.setLoveLanguages(sessionToken, alex.id, [])).toEqual(refused("rate-limited"));
        expect(await subject.api.getHousehold(sessionToken)).toMatchObject({
          ok: true,
          value: { members: [{ loveLanguages: ["quality-time"] }, { loveLanguages: [] }] },
        });
      });
    });

    it("deletes the Household and signs the session out", async () => {
      const sessionToken = await signIn();
      await setUpAlexAndSam(sessionToken);

      expect(await subject.api.deleteHousehold(sessionToken)).toEqual({
        ok: true,
        value: undefined,
      });
      expect(await subject.api.getHousehold(sessionToken)).toEqual({
        ok: false,
        error: "signed-out",
      });
    });

    it("starts a new sign-in from scratch after deletion", async () => {
      const sessionToken = await signIn();
      await setUpAlexAndSam(sessionToken);
      await subject.api.deleteHousehold(sessionToken);

      expect(await subject.api.getHousehold(await signIn())).toEqual({
        ok: false,
        error: "household-not-set-up",
      });
    });

    it("can't delete before setup, and signs the session out anyway", async () => {
      const sessionToken = await signIn();

      expect(await subject.api.deleteHousehold(sessionToken)).toEqual({
        ok: false,
        error: "household-not-set-up",
      });
      expect(await subject.api.getHousehold(sessionToken)).toEqual({
        ok: false,
        error: "signed-out",
      });
    });

    it("exports the Household with its Members in order", async () => {
      const sessionToken = await signIn();
      const { alex, sam } = await setUpAlexAndSam(sessionToken);

      const exported = await subject.api.exportHousehold(sessionToken);

      expect(exported.ok && exported.value.household.members).toEqual([
        { id: alex.id, name: "Alex", loveLanguages: [], linked: true },
        { id: sam.id, name: "Sam", email: "sam@example.com", loveLanguages: [], linked: false },
      ]);
      expect(exported.ok && exported.value.exportedAt).toEqual(expect.any(String));
    });

    it("refuses exports past the per-minute limit as rate-limited", async () => {
      const sessionToken = await signIn();
      await setUpAlexAndSam(sessionToken);
      for (let i = 0; i < EXPORTS_PER_MINUTE; i++) {
        expect((await subject.api.exportHousehold(sessionToken)).ok).toBe(true);
      }

      expect(await subject.api.exportHousehold(sessionToken)).toEqual({
        ok: false,
        error: "rate-limited",
      });
    });

    it("can't export before setup", async () => {
      expect(await subject.api.exportHousehold(await signIn())).toEqual({
        ok: false,
        error: "household-not-set-up",
      });
    });

    it.each(["leaveHousehold", "deleteHousehold", "exportHousehold"] as const)(
      "treats %s with a session token it never issued as signed out",
      async (call) => {
        expect(await subject.api[call]("made-up")).toEqual({ ok: false, error: "signed-out" });
      },
    );

    describe("a Household invite", () => {
      const done = { ok: true, value: undefined };
      const waiting = { ok: true, value: { status: "waiting" } };
      const notWaiting = { ok: true, value: { status: "not-waiting" } };
      const refused = (error: string) => ({ ok: false, error });

      const alexInvitesSam = async () => {
        const alex = await signIn("apple");
        const sam = await signIn("google");
        await setUpAlexAndSam(alex);
        const invite = await subject.api.createHouseholdInvite(alex);
        if (!invite.ok) throw new Error(invite.error);
        return { alex, sam, ...invite.value };
      };
      const samIsWaiting = async () => {
        const invited = await alexInvitesSam();
        await subject.api.redeemJoinCode(invited.sam, invited.joinCode);
        const shown = await subject.api.getHouseholdInvite(invited.alex);
        if (!shown.ok || !shown.value.waitingJoin) throw new Error("Sam isn't waiting");
        return { ...invited, waitingJoinId: shown.value.waitingJoin.id };
      };
      const samHasJoined = async () => {
        const { alex, sam, waitingJoinId } = await samIsWaiting();
        const confirmed = await subject.api.confirmWaitingJoin(alex, waitingJoinId);
        if (!confirmed.ok) throw new Error(confirmed.error);
        return { alex, sam };
      };

      it("is live until it's cancelled", async () => {
        const { alex, sam, joinCode, expiresAt } = await alexInvitesSam();
        expect(joinCode).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}$/);
        expect(await subject.api.getHouseholdInvite(alex)).toEqual({ ok: true, value: { expiresAt } });

        expect(await subject.api.cancelHouseholdInvite(alex)).toEqual(done);

        expect(await subject.api.getHouseholdInvite(alex)).toEqual(refused("no-household-invite"));
        expect(await subject.api.cancelHouseholdInvite(alex)).toEqual(refused("no-household-invite"));
        expect(await subject.api.redeemJoinCode(sam, joinCode)).toEqual(refused("join-code-not-valid"));
      });

      it("is replaced by a new one, whose code is the only one that works", async () => {
        const { alex, sam, joinCode } = await alexInvitesSam();
        const newer = await subject.api.createHouseholdInvite(alex);

        expect(await subject.api.redeemJoinCode(sam, joinCode)).toEqual(refused("join-code-not-valid"));
        expect(newer.ok && (await subject.api.redeemJoinCode(sam, newer.value.joinCode))).toEqual(waiting);
      });

      it("keeps one wait however often the partner redeems, and ends by letting them in once the inviter confirms", async () => {
        const { alex, sam, joinCode } = await alexInvitesSam();
        expect(await subject.api.getJoinProgress(sam)).toEqual(notWaiting);
        const typedLoosely = ` ${joinCode.toLowerCase()}`.padEnd(LONGEST_TEXT_THE_API_READS);
        expect(await subject.api.redeemJoinCode(sam, typedLoosely)).toEqual(waiting);
        const firstShown = await subject.api.getHouseholdInvite(alex);
        expect(await subject.api.redeemJoinCode(sam, joinCode)).toEqual(waiting);
        expect(await subject.api.getJoinProgress(sam)).toEqual(waiting);
        expect(await subject.api.getHousehold(sam)).toEqual(refused("household-not-set-up"));
        const edited = await subject.api.updateHousehold(alex, { members: [], timeZone: "America/Chicago" });
        expect(edited).toMatchObject({ ok: true, value: { timeZone: "America/Chicago" } });
        const shown = await subject.api.getHouseholdInvite(alex);
        expect(shown).toEqual(firstShown);
        const waitingJoin = shown.ok ? shown.value.waitingJoin : undefined;
        expect(waitingJoin).toEqual({ id: expect.any(String), redeemedAt: expect.any(String) });
        if (!waitingJoin) throw new Error("Sam isn't waiting");

        expect(await subject.api.confirmWaitingJoin(alex, waitingJoin.id)).toEqual(done);

        const alexsView = await subject.api.getHousehold(alex);
        const samsView = await subject.api.getHousehold(sam);
        if (!alexsView.ok || !samsView.ok) throw new Error("Both should have a Household");
        expect(samsView.value.id).toBe(alexsView.value.id);
        expect(alexsView.value.members).toMatchObject([{ linked: true, you: true }, { linked: true, you: false }]);
        expect(samsView.value.members).toMatchObject([{ linked: true, you: false }, { linked: true, you: true }]);
        expect(await subject.api.getJoinProgress(sam)).toEqual({
          ok: true,
          value: { status: "has-household", household: samsView.value },
        });
        expect(await subject.api.exportHousehold(alex)).toMatchObject({
          ok: true,
          value: { household: { members: [{ name: "Alex", linked: true }, { name: "Sam", linked: true }] } },
        });
        const samsId = samsView.value.members[1]?.id ?? someMemberId;
        await subject.api.updateHousehold(sam, { members: [{ id: samsId, name: "Samantha" }] });
        expect(await subject.api.getHousehold(alex)).toMatchObject({ ok: true, value: { members: [{ name: "Alex" }, { name: "Samantha" }] } });
        expect(await subject.api.confirmWaitingJoin(alex, waitingJoin.id)).toEqual(refused("no-waiting-join"));
        expect(await subject.api.createHouseholdInvite(alex)).toEqual(refused("every-member-linked"));
        expect(await subject.api.getHouseholdInvite(alex)).toEqual(refused("no-household-invite"));
        expect(await subject.api.cancelHouseholdInvite(alex)).toEqual(refused("no-household-invite"));
      });

      it("ends, with its code, when the inviter declines the waiting join", async () => {
        const { alex, sam, joinCode, waitingJoinId } = await samIsWaiting();
        expect(await subject.api.declineWaitingJoin(alex, someWaitingJoinId)).toEqual(refused("no-waiting-join"));

        expect(await subject.api.declineWaitingJoin(alex, waitingJoinId)).toEqual(done);

        expect(await subject.api.getJoinProgress(sam)).toEqual(notWaiting);
        expect(await subject.api.redeemJoinCode(sam, joinCode)).toEqual(refused("join-code-not-valid"));
      });

      it.each([
        ["cancels it", (alex: string) => subject.api.cancelHouseholdInvite(alex)],
        ["replaces it", (alex: string) => subject.api.createHouseholdInvite(alex)],
      ])("ends the wait on it when the inviter %s", async (_, end) => {
        const { alex, sam, waitingJoinId } = await samIsWaiting();

        expect((await end(alex)).ok).toBe(true);

        expect(await subject.api.getJoinProgress(sam)).toEqual(notWaiting);
        expect(await subject.api.confirmWaitingJoin(alex, waitingJoinId)).toEqual(refused("no-waiting-join"));
      });

      it("keeps its code when the joiner withdraws", async () => {
        const { alex, sam, joinCode, expiresAt } = await samIsWaiting();

        expect(await subject.api.withdrawWaitingJoin(sam)).toEqual(done);

        expect(await subject.api.withdrawWaitingJoin(sam)).toEqual(refused("no-waiting-join"));
        expect(await subject.api.getHouseholdInvite(alex)).toEqual({ ok: true, value: { expiresAt } });
        expect(await subject.api.redeemJoinCode(sam, joinCode)).toEqual(waiting);
      });

      it("tells a waiting person nothing about any other code, but says when text can't be one", async () => {
        const { sam } = await samIsWaiting();

        expect(await subject.api.redeemJoinCode(sam, aCodeNobodyMade)).toEqual(refused("already-waiting-to-join"));
        expect(await subject.api.redeemJoinCode(sam, notAJoinCode)).toEqual(refused("join-code-not-valid"));
      });

      it("loses its wait when the joiner deletes their account, and ends when the inviter deletes theirs", async () => {
        const { alex, sam, joinCode, waitingJoinId } = await samIsWaiting();

        await subject.api.deleteHousehold(sam);

        expect(await subject.api.confirmWaitingJoin(alex, waitingJoinId)).toEqual(refused("no-waiting-join"));

        const samAgain = await signIn("google");
        expect(await subject.api.redeemJoinCode(samAgain, joinCode)).toEqual(waiting);
        await subject.api.deleteHousehold(alex);

        expect(await subject.api.getJoinProgress(samAgain)).toEqual(notWaiting);
        expect(await subject.api.redeemJoinCode(samAgain, joinCode)).toEqual(refused("join-code-not-valid"));
      });

      it("lets nobody in when the joiner set up their own Household meanwhile, which is what any code then tells them, and keeps its code", async () => {
        const { alex, sam, expiresAt, waitingJoinId } = await samIsWaiting();
        const own = await subject.api.setUpHousehold(sam, { ...alexAndSam, yourName: "Sam", otherMembers: [{ name: "Alex" }] });
        expect(await subject.api.redeemJoinCode(sam, aCodeNobodyMade)).toEqual(refused("household-already-set-up"));
        expect(await subject.api.getJoinProgress(sam)).toEqual({ ok: true, value: { status: "has-household", household: own.ok && own.value } });
        expect(await subject.api.getHouseholdInvite(alex)).toMatchObject({ ok: true, value: { waitingJoin: { id: waitingJoinId } } });

        expect(await subject.api.confirmWaitingJoin(alex, waitingJoinId)).toEqual(refused("no-waiting-join"));

        expect(await subject.api.getHousehold(sam)).toEqual(own);
        expect(await subject.api.getHouseholdInvite(alex)).toEqual({ ok: true, value: { expiresAt } });
      });

      it("refuses text that isn't a live code, and anyone who already has a Household", async () => {
        const { alex, sam, joinCode } = await alexInvitesSam();
        expect(await subject.api.redeemJoinCode(sam, notAJoinCode)).toEqual(refused("join-code-not-valid"));
        await subject.api.setUpHousehold(sam, alexAndSam);

        expect(await subject.api.redeemJoinCode(sam, joinCode)).toEqual(refused("household-already-set-up"));
        expect(await subject.api.redeemJoinCode(alex, joinCode)).toEqual(refused("already-in-this-household"));
        expect(await subject.api.redeemJoinCode(alex, notAJoinCode)).toEqual(refused("join-code-not-valid"));
      });

      it("once confirmed, keeps the partner's email theirs to change, and refuses nothing when it's sent as it is", async () => {
        const { alex, sam } = await samHasJoined();
        const household = await subject.api.getHousehold(sam);
        const samsId = household.ok && household.value.members.find(({ you }) => you)?.id;
        if (!samsId) throw new Error("Sam should be a Member");
        const samsEmail = (email: string) => ({ members: [{ id: samsId, email }] });
        expect((await subject.api.updateHousehold(sam, samsEmail("samantha@example.com"))).ok).toBe(true);

        expect(await subject.api.updateHousehold(alex, samsEmail("sam@example.com"))).toEqual(refused("unreachable"));

        expect(await subject.api.updateHousehold(alex, samsEmail("samantha@example.com"))).toEqual(await subject.api.getHousehold(alex));
      });

      it("once confirmed, lets either person leave, which signs out only them and keeps what the other can see", async () => {
        for (const [whoLeaves, whoStays, provider] of [["sam", "alex", "google"], ["alex", "sam", "apple"]] as const) {
          const joined = await samHasJoined();
          const [leaver, stayer] = [joined[whoLeaves], joined[whoStays]];
          const before = await subject.api.getHousehold(leaver);
          const leaversId = before.ok && before.value.members.find(({ you }) => you)?.id;
          if (!leaversId) throw new Error("The leaver should be a Member");
          await subject.api.updateHousehold(leaver, { members: [{ id: leaversId, email: "leaver@example.com" }] });
          await subject.api.addTopic(leaver, { text: "Feeling stretched at work", private: true });
          const shared = await subject.api.addTopic(leaver, { text: "Daycare costs", private: false });

          expect(await subject.api.leaveHousehold(leaver)).toEqual(done);

          expect(await subject.api.getHousehold(leaver)).toEqual(refused("signed-out"));
          expect(await subject.api.getHousehold(await signIn(provider))).toEqual(refused("household-not-set-up"));
          const kept = await subject.api.getHousehold(stayer);
          const left = kept.ok && kept.value.members.find(({ id }) => id === leaversId);
          expect(left).toEqual({ id: leaversId, name: whoLeaves === "sam" ? "Sam" : "Alex", loveLanguages: [], linked: false, you: false });
          expect(await subject.api.listTopics(stayer)).toEqual({ ok: true, value: { topics: [shared.ok && shared.value] } });

          const newCode = await subject.api.createHouseholdInvite(stayer);
          const leaverAgain = await signIn(provider);
          expect(newCode.ok && (await subject.api.redeemJoinCode(leaverAgain, newCode.value.joinCode))).toEqual(waiting);
          const invite = await subject.api.getHouseholdInvite(stayer);
          if (!invite.ok || !invite.value.waitingJoin) throw new Error("The leaver should be waiting to come back");
          expect(await subject.api.confirmWaitingJoin(stayer, invite.value.waitingJoin.id)).toEqual(done);
          expect(await subject.api.listTopics(leaverAgain)).toEqual({ ok: true, value: { topics: [shared.ok && shared.value] } });

          expect(await subject.api.leaveHousehold(leaverAgain)).toEqual(done);
          expect(await subject.api.deleteHousehold(stayer)).toEqual(done);
        }
      });

      it("once confirmed, keeps each person's Love languages theirs to change, and clears them when they leave", async () => {
        const { alex, sam } = await samHasJoined();
        const household = await subject.api.getHousehold(sam);
        const samsId = household.ok && household.value.members.find(({ you }) => you)?.id;
        if (!samsId) throw new Error("Sam should be a Member");
        await subject.api.setLoveLanguages(sam, samsId, ["physical-touch"]);

        expect(await subject.api.setLoveLanguages(alex, samsId, ["quality-time"])).toEqual(refused("love-languages-owned-by-member"));

        expect(await subject.api.getHousehold(alex)).toMatchObject({ ok: true, value: { members: [{}, { loveLanguages: ["physical-touch"] }] } });
        await subject.api.leaveHousehold(sam);
        expect(await subject.api.getHousehold(alex)).toMatchObject({ ok: true, value: { members: [{}, { loveLanguages: [] }] } });
      });

      it("refuses to let the last person leave, or to delete the Household while both are in it", async () => {
        const { alex, sam } = await samHasJoined();

        expect(await subject.api.deleteHousehold(alex)).toEqual(refused("other-member-linked"));
        expect((await subject.api.getHousehold(sam)).ok).toBe(true);
        await subject.api.leaveHousehold(sam);

        expect(await subject.api.leaveHousehold(alex)).toEqual(refused("last-linked-member"));
        expect(await subject.api.deleteHousehold(alex)).toEqual(done);
      });

      it("once confirmed, shares Topics, ActionItems, ImportantDates, the schedule and the Agenda, whoever changes them", async () => {
        const { alex, sam } = await samHasJoined();
        const household = await subject.api.getHousehold(sam);
        const samsId = household.ok && household.value.members.find(({ you }) => you)?.id;
        if (!samsId) throw new Error("Sam should be a Member");
        const alexsTopic = await subject.api.addTopic(alex, { text: "Plan a weekend away", private: false });
        const samsTopic = await subject.api.addTopic(sam, { text: "Daycare costs", private: false });
        const callTheInsurer = await subject.api.addActionItem(sam, { text: "Call the insurer", owner: samsId, dueOn: null });
        const inThreeDays = addDays(todayFor(alexAndSam, subject.now()), 3);
        const [, month = 1, day = 1] = inThreeDays.split("-").map(Number);
        const birthday = await subject.api.addImportantDate(sam, { ...momsBirthday, month, day });
        await subject.api.setMeetingSchedule(sam, {
          cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
          time: "19:00",
        });
        if (!alexsTopic.ok || !samsTopic.ok || !callTheInsurer.ok || !birthday.ok) throw new Error("Not everything was added");
        expect(samsTopic.value.author).toBe(samsId);

        const topics = [{ ...alexsTopic.value, text: "Plan a week away" }, samsTopic.value];
        expect(await subject.api.updateTopic(sam, alexsTopic.value.id, { text: "Plan a week away" })).toEqual({ ok: true, value: topics[0] });
        for (const person of [alex, sam]) {
          expect(await subject.api.listTopics(person)).toEqual({ ok: true, value: { topics } });
          expect(await subject.api.listActionItems(person)).toEqual({ ok: true, value: { actionItems: [callTheInsurer.value] } });
          expect(await subject.api.listImportantDates(person)).toEqual({ ok: true, value: { importantDates: [birthday.value] } });
          expect(await subject.api.getMeetingSchedule(person)).toMatchObject({ ok: true, value: { time: "19:00" } });
          expect(await subject.api.getAgenda(person)).toMatchObject({
            ok: true,
            value: {
              meeting: { kind: "scheduled" },
              sections: [
                { kind: "new-topics", topics },
                { kind: "important-dates", importantDates: [{ importantDate: birthday.value, on: inThreeDays }] },
              ],
            },
          });
        }

        await subject.api.markActionItemDone(alex, callTheInsurer.value.id);
        expect(await subject.api.listActionItems(sam)).toEqual({ ok: true, value: { actionItems: [] } });
        await subject.api.reopenActionItem(sam, callTheInsurer.value.id);

        const schedule = await subject.api.getMeetingSchedule(alex);
        const occurrence = schedule.ok && schedule.value.upcoming[0]?.occurrence;
        if (!occurrence) throw new Error("The schedule has no Meeting to skip");
        const emailTheInsurer = await subject.api.updateActionItem(alex, callTheInsurer.value.id, { text: "Email the insurer", owner: samsId, dueOn: null });
        const mumsBirthday = await subject.api.updateImportantDate(alex, birthday.value.id, { ...momsBirthday, title: "Mum" });
        const skipped = await subject.api.changeOccurrence(alex, occurrence, { kind: "skip" });
        if (!emailTheInsurer.ok || !mumsBirthday.ok || !skipped.ok) throw new Error("Alex's changes weren't saved");
        expect(await subject.api.removeTopic(sam, alexsTopic.value.id)).toEqual(done);
        for (const person of [alex, sam]) {
          expect(await subject.api.listTopics(person)).toEqual({ ok: true, value: { topics: [samsTopic.value] } });
          expect(await subject.api.listActionItems(person)).toEqual({ ok: true, value: { actionItems: [emailTheInsurer.value] } });
          expect(await subject.api.listImportantDates(person)).toEqual({ ok: true, value: { importantDates: [mumsBirthday.value] } });
          expect(await subject.api.getMeetingSchedule(person)).toEqual({ ok: true, value: skipped.value.schedule });
        }
        expect(skipped.value.schedule.upcoming[0]).toMatchObject({ occurrence, status: "skipped" });

        expect(await subject.api.removeActionItem(alex, callTheInsurer.value.id)).toEqual(done);
        expect(await subject.api.removeImportantDate(alex, birthday.value.id)).toEqual(done);
        expect(await subject.api.listActionItems(sam)).toEqual({ ok: true, value: { actionItems: [] } });
        expect(await subject.api.listImportantDates(sam)).toEqual({ ok: true, value: { importantDates: [] } });
      });

      it("once confirmed, hides a Topic its author makes private after Consent, until the next Consent, but not one only reworded", async () => {
        const { alex, sam } = await samHasJoined();
        const { api } = subject;
        const add = async (text: string, isPrivate: boolean) => {
          const added = await api.addTopic(alex, { text, private: isPrivate });
          if (!added.ok) throw new Error(added.error);
          return added.value;
        };
        const consentToANewMeeting = async () => {
          const started = await api.startMeeting(alex);
          if (!started.ok) throw new Error(started.error);
          expect((await api.recordConsent(alex, started.value.id)).ok).toBe(true);
          return started.value.id;
        };
        const samSees = async (topics: readonly TopicView[]) =>
          expect(await api.listTopics(sam)).toEqual({ ok: true, value: { topics } });
        const bothAgendasShow = async (topics: readonly TopicView[]) => {
          for (const person of [alex, sam]) {
            const agenda = await api.getAgenda(person);
            expect(agenda.ok && agenda.value.sections[0]).toEqual({ kind: "new-topics", topics });
          }
        };
        const surprise = await add("Sam's birthday surprise", true);
        const daycare = await add("Daycare costs", false);
        const firstMeeting = await consentToANewMeeting();
        await untilTheClockMoves();

        const party = { ...surprise, text: "Party on Saturday" };
        expect(await api.updateTopic(alex, surprise.id, { text: party.text, private: true })).toEqual({ ok: true, value: party });
        const hidden = { ...daycare, private: true };
        expect(await api.updateTopic(alex, daycare.id, { private: true })).toEqual({ ok: true, value: hidden });

        await samSees([party]);
        await bothAgendasShow([party]);
        expect(await api.updateTopic(sam, daycare.id, { text: "Seen" })).toEqual(refused("topic-not-found"));
        expect(await api.removeTopic(sam, daycare.id)).toEqual(refused("topic-not-found"));
        expect(await api.reorderTopics(sam, [daycare.id, surprise.id])).toEqual(refused("order-out-of-date"));

        await api.updateTopic(alex, surprise.id, { private: false });
        await api.updateTopic(alex, surprise.id, { private: true });
        await samSees([]);

        expect((await api.endMeeting(alex, firstMeeting)).ok).toBe(true);
        await consentToANewMeeting();
        await samSees([party, hidden]);
        await bothAgendasShow([party, hidden]);
      });

      it("once confirmed, keeps each Private Topic and Device to its Member, until Consent in one Meeting reveals the Topics, and only one of them records", async () => {
        const { alex, sam } = await samHasJoined();
        const add = async (person: string, text: string, isPrivate: boolean) => {
          const added = await subject.api.addTopic(person, { text, private: isPrivate });
          if (!added.ok) throw new Error(added.error);
          return added.value;
        };
        const weekend = await add(alex, "Plan a weekend away", false);
        const surprise = await add(alex, "Sam's birthday surprise", true);
        const daycare = await add(sam, "Daycare costs", false);
        const topicsSeenBy = async (person: string) => {
          const listed = await subject.api.listTopics(person);
          if (!listed.ok) throw new Error(listed.error);
          return listed.value.topics;
        };
        const bothAgendasShow = async (topics: readonly TopicView[]) => {
          for (const person of [alex, sam]) {
            const agenda = await subject.api.getAgenda(person);
            expect(agenda.ok && agenda.value.sections[0]).toEqual({ kind: "new-topics", topics });
          }
        };
        await subject.api.registerDeviceToken(sam, DeviceToken.parse("ExponentPushToken[sams-phone]"));
        const exportedFor = async (person: string) => {
          const exported = await subject.api.exportHousehold(person);
          if (!exported.ok) throw new Error(exported.error);
          return exported.value.sections;
        };

        expect(await topicsSeenBy(sam)).toEqual([weekend, daycare]);
        expect(await subject.api.updateTopic(sam, surprise.id, { text: "Seen" })).toEqual(refused("topic-not-found"));
        expect(await subject.api.removeTopic(sam, surprise.id)).toEqual(refused("topic-not-found"));
        expect(await subject.api.reorderTopics(sam, [daycare.id, weekend.id])).toEqual({ ok: true, value: { topics: [daycare, weekend] } });
        expect(await topicsSeenBy(alex)).toEqual([daycare, surprise, weekend]);
        await bothAgendasShow([daycare, weekend]);

        const started = await subject.api.startMeeting(alex);
        if (!started.ok) throw new Error(started.error);
        expect(await subject.api.startMeeting(sam)).toEqual(refused("on-partners-phone"));
        expect(await topicsSeenBy(sam)).toEqual([daycare, weekend]);
        await bothAgendasShow([daycare, weekend]);
        expect(await subject.api.updateTopic(sam, surprise.id, { text: "Seen" })).toEqual(refused("topic-not-found"));
        const heldOnFor = [
          { person: alex, heldOn: { kind: "this-phone" } },
          { person: sam, heldOn: { kind: "partners-phone", name: "Alex" } },
        ];
        for (const { person, heldOn } of heldOnFor) {
          expect(await subject.api.getAgenda(person)).toMatchObject({
            ok: true,
            value: { meeting: { kind: "in-progress", meetingId: started.value.id, heldOn } },
          });
        }
        expect(await subject.api.recordConsent(sam, started.value.id)).toEqual(refused("on-partners-phone"));
        const consented = await subject.api.recordConsent(alex, started.value.id);
        expect(await topicsSeenBy(sam)).toEqual([daycare, surprise, weekend]);
        await bothAgendasShow([daycare, surprise, weekend]);
        if (!consented.ok) throw new Error(consented.error);
        const { consent } = consented.value;
        expect(await subject.api.getMeeting(sam, started.value.id)).toMatchObject({ value: { consent, heldOn: { kind: "partners-phone", name: "Alex" } } });
        expect(await subject.api.recordConsent(sam, started.value.id)).toEqual(refused("on-partners-phone"));
        expect(await subject.api.requestUploadSlot(sam, started.value.id)).toEqual(refused("not-recording-member"));
        expect(await subject.api.confirmUpload(sam, started.value.id)).toEqual(refused("not-recording-member"));
        expect(await subject.api.discardRecording(sam, started.value.id, 1)).toEqual(refused("not-recording-member"));

        expect(await exportedFor(sam)).toMatchObject({ topics: [{ id: daycare.id }, { id: weekend.id }], devices: [{}] });
        expect(await exportedFor(alex)).toMatchObject({ topics: [{ id: daycare.id }, { id: surprise.id }, { id: weekend.id }], devices: [] });
      });

      it("once confirmed, shows a partner's Private Topics only once that partner reveals them during a Meeting, never with the starter's Consent or Reveal, and a later tap shows newer ones", async () => {
        const { alex, sam } = await samHasJoined();
        const { api } = subject;
        const worry = await api.addTopic(sam, { text: "Feeling stretched at work", private: true });
        if (!worry.ok) throw new Error(worry.error);
        const alexSees = async (topics: readonly TopicView[]) => {
          expect(await api.listTopics(alex)).toEqual({ ok: true, value: { topics } });
          const agenda = await api.getAgenda(alex);
          expect(agenda.ok && agenda.value.sections[0]).toEqual({ kind: "new-topics", topics });
        };
        const alexStarts = async () => {
          const started = await api.startMeeting(alex);
          if (!started.ok) throw new Error(started.error);
          return started.value.id;
        };

        const first = await alexStarts();
        expect((await api.recordConsent(alex, first)).ok).toBe(true);
        await alexSees([]);
        expect((await api.endMeeting(alex, first)).ok).toBe(true);
        await alexSees([]);
        expect(await api.revealPrivateTopics(sam, first)).toEqual(refused("meeting-not-in-progress"));

        const second = await alexStarts();
        expect(await api.revealPrivateTopics(alex, second)).toEqual({ ok: true, value: undefined });
        await alexSees([]);
        expect(await api.revealPrivateTopics(sam, second)).toEqual({ ok: true, value: undefined });
        await alexSees([worry.value]);

        await untilTheClockMoves();
        const surprise = await api.addTopic(sam, { text: "Alex's birthday surprise", private: true });
        if (!surprise.ok) throw new Error(surprise.error);
        await alexSees([worry.value]);
        await untilTheClockMoves();
        expect(await api.revealPrivateTopics(sam, second)).toEqual({ ok: true, value: undefined });
        await alexSees([worry.value, surprise.value]);
      });

      it("once confirmed, makes whichever partner starts and agrees the Recording Member, and keeps the other out", async () => {
        const { alex, sam } = await samHasJoined();
        const household = await subject.api.getHousehold(alex);
        if (!household.ok) throw new Error(household.error);
        const [alexsId, samsId] = household.value.members.map(({ id }) => id);

        for (const [starter, partner, recordingMemberId] of [[sam, alex, samsId], [alex, sam, alexsId]] as const) {
          const started = await subject.api.startMeeting(starter);
          if (!started.ok) throw new Error(started.error);
          const { id } = started.value;

          expect(await subject.api.recordConsent(partner, id)).toEqual(refused("on-partners-phone"));
          expect(await subject.api.recordConsent(starter, id)).toMatchObject({ ok: true, value: { consent: { recordingMemberId } } });
          expect(await subject.api.requestUploadSlot(partner, id)).toEqual(refused("not-recording-member"));

          expect(await subject.api.endMeeting(partner, id)).toMatchObject({ ok: true, value: { status: "ended" } });
          expect(await subject.api.recordConsent(partner, id)).toEqual(refused("meeting-not-in-progress"));
        }
      });

      it("can't be made, seen, cancelled or answered before setup", async () => {
        const sessionToken = await signIn();
        const notSetUp = refused("household-not-set-up");

        expect(await subject.api.createHouseholdInvite(sessionToken)).toEqual(notSetUp);
        expect(await subject.api.getHouseholdInvite(sessionToken)).toEqual(notSetUp);
        expect(await subject.api.cancelHouseholdInvite(sessionToken)).toEqual(notSetUp);
        expect(await subject.api.confirmWaitingJoin(sessionToken, someWaitingJoinId)).toEqual(notSetUp);
        expect(await subject.api.declineWaitingJoin(sessionToken, someWaitingJoinId)).toEqual(notSetUp);
      });

      it("can't be made while two Members are unlinked", async () => {
        const sessionToken = await signIn();
        await subject.api.setUpHousehold(sessionToken, { ...alexAndSam, otherMembers: [{ name: "Sam" }, { name: "Robin" }] });

        expect(await subject.api.createHouseholdInvite(sessionToken)).toEqual(refused("several-members-unlinked"));
      });

      it("limits how often each person makes, redeems and withdraws in an hour, counting text that can't be a code and tries made before deleting the account", async () => {
        const sessionToken = await signIn();
        for (const [max, call, usual] of [
          [HOUSEHOLD_INVITES_PER_HOUR, () => subject.api.createHouseholdInvite(sessionToken), "household-not-set-up"],
          [REDEEMS_PER_HOUR, () => subject.api.redeemJoinCode(sessionToken, aCodeNobodyMade), "join-code-not-valid"],
          [WAITING_JOIN_WITHDRAWALS_PER_HOUR, () => subject.api.withdrawWaitingJoin(sessionToken), "no-waiting-join"],
        ] as const) {
          for (let i = 0; i < max; i++) expect(await call()).toEqual(refused(usual));
          expect(await call()).toEqual(refused("rate-limited"));
        }

        const onAnotherPhone = await signIn();
        expect(await subject.api.createHouseholdInvite(onAnotherPhone)).toEqual(refused("rate-limited"));
        expect(await subject.api.redeemJoinCode(onAnotherPhone, aCodeNobodyMade)).toEqual(refused("rate-limited"));
        expect(await subject.api.withdrawWaitingJoin(onAnotherPhone)).toEqual(refused("rate-limited"));

        const someoneElse = await signIn("google");
        expect(await subject.api.createHouseholdInvite(someoneElse)).toEqual(refused("household-not-set-up"));
        expect(await subject.api.withdrawWaitingJoin(someoneElse)).toEqual(refused("no-waiting-join"));
        expect(await subject.api.redeemJoinCode(someoneElse, "Z".repeat(LONGEST_TEXT_THE_API_READS + 1))).toEqual(refused("unreachable"));
        for (let i = 1; i < REDEEMS_PER_HOUR; i++) {
          expect(await subject.api.redeemJoinCode(someoneElse, notAJoinCode)).toEqual(refused("join-code-not-valid"));
        }
        expect(await subject.api.redeemJoinCode(someoneElse, aCodeNobodyMade)).toEqual(refused("rate-limited"));
        await subject.api.deleteHousehold(someoneElse);
        expect(await subject.api.redeemJoinCode(await signIn("google"), aCodeNobodyMade)).toEqual(refused("rate-limited"));
      });

      it("treats a session token it never issued as signed out on every call", async () => {
        const signedOut = refused("signed-out");

        expect(await subject.api.createHouseholdInvite("made-up")).toEqual(signedOut);
        expect(await subject.api.getHouseholdInvite("made-up")).toEqual(signedOut);
        expect(await subject.api.cancelHouseholdInvite("made-up")).toEqual(signedOut);
        expect(await subject.api.confirmWaitingJoin("made-up", someWaitingJoinId)).toEqual(signedOut);
        expect(await subject.api.declineWaitingJoin("made-up", someWaitingJoinId)).toEqual(signedOut);
        expect(await subject.api.redeemJoinCode("made-up", aCodeNobodyMade)).toEqual(signedOut);
        expect(await subject.api.getJoinProgress("made-up")).toEqual(signedOut);
        expect(await subject.api.withdrawWaitingJoin("made-up")).toEqual(signedOut);
      });
    });

    describe("the Meeting Schedule", () => {
      const everyTuesday = {
        cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
        time: "19:00",
      } as const;

      const withSchedule = async () => {
        const sessionToken = await signIn();
        const { sam } = await setUpAlexAndSam(sessionToken);
        const saved = await subject.api.setMeetingSchedule(sessionToken, everyTuesday);
        if (!saved.ok) throw new Error(`setting the schedule failed: ${saved.error}`);
        return { sessionToken, sam, saved: saved.value };
      };

      it("holds the schedule in the Household's zone", async () => {
        const sessionToken = await signIn();
        await subject.api.setUpHousehold(sessionToken, { ...alexAndSam, timeZone: "Europe/London" });

        const saved = await subject.api.setMeetingSchedule(sessionToken, everyTuesday);

        expect(saved.ok && saved.value.schedule.timeZone).toBe("Europe/London");
      });

      it("has none until one is set, and none before setup", async () => {
        const sessionToken = await signIn();

        expect(await subject.api.getMeetingSchedule(sessionToken)).toEqual({
          ok: false,
          error: "household-not-set-up",
        });
        await setUpAlexAndSam(sessionToken);
        expect(await subject.api.getMeetingSchedule(sessionToken)).toEqual({
          ok: false,
          error: "no-meeting-schedule",
        });
      });

      it("can't set the schedule, change a Meeting or start one before setup", async () => {
        const sessionToken = await signIn();
        const notSetUp = { ok: false, error: "household-not-set-up" };

        expect(await subject.api.setMeetingSchedule(sessionToken, everyTuesday)).toEqual(notSetUp);
        expect(await subject.api.changeOccurrence(sessionToken, "2026-11-03", { kind: "skip" })).toEqual(notSetUp);
        expect(await subject.api.startMeeting(sessionToken)).toEqual(notSetUp);
        expect(await subject.api.recordConsent(sessionToken, someMeetingId)).toEqual(notSetUp);
      });

      it("can't change a Meeting before a schedule is set", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);

        expect(await subject.api.changeOccurrence(sessionToken, "2026-11-03", { kind: "skip" })).toEqual({
          ok: false,
          error: "no-meeting-schedule",
        });
      });

      it("sets the schedule, lists Tuesdays at 19:00, and sends the invite to Sam's email", async () => {
        const { sessionToken, saved } = await withSchedule();

        const household = await subject.api.getHousehold(sessionToken);
        const sam = household.ok ? household.value.members.find(({ name }) => name === "Sam") : undefined;
        expect(saved).toMatchObject({ invites: "sent", sentTo: [sam?.id] });
        expect(saved.schedule.upcoming.length).toBeGreaterThan(1);
        for (const meeting of saved.schedule.upcoming) {
          expect(meeting).toMatchObject({ time: "19:00", status: "scheduled" });
          expect(new Date(`${meeting.date}T12:00:00Z`).getUTCDay()).toBe(2);
        }
        expect(await subject.api.getMeetingSchedule(sessionToken)).toEqual({ ok: true, value: saved.schedule });
      });

      it("sends no invite when the same schedule is set again, and leaves the schedule as it was", async () => {
        const { sessionToken, saved } = await withSchedule();

        const again = await subject.api.setMeetingSchedule(sessionToken, everyTuesday);

        expect(again).toEqual({ ok: true, value: { schedule: saved.schedule, invites: "unchanged", sentTo: [] } });
      });

      it("refuses a first Meeting more than a year ahead", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);

        expect(
          await subject.api.setMeetingSchedule(sessionToken, { ...everyTuesday, startsOn: "9999-12-28" }),
        ).toEqual({ ok: false, error: "too-far-ahead" });
      });

      it("says no invite went out when no Member has an email", async () => {
        const sessionToken = await signIn();
        await subject.api.setUpHousehold(sessionToken, { ...alexAndSam, otherMembers: [{ name: "Sam" }] });

        const saved = await subject.api.setMeetingSchedule(sessionToken, everyTuesday);

        expect(saved.ok && saved.value).toMatchObject({ invites: "no-recipients", sentTo: [] });
      });

      it("skips the next Meeting, keeping it listed, and sends the invite to Sam's email", async () => {
        const { sessionToken, sam, saved } = await withSchedule();
        const [next] = saved.schedule.upcoming;

        const skipped = await subject.api.changeOccurrence(sessionToken, next?.occurrence ?? "", { kind: "skip" });

        expect(skipped.ok && skipped.value.schedule.upcoming[0]).toMatchObject({
          occurrence: next?.occurrence,
          status: "skipped",
        });
        expect(skipped.ok && skipped.value).toMatchObject({ invites: "sent", sentTo: [sam.id] });
      });

      it("refuses to change a day the schedule holds no Meeting on", async () => {
        const { sessionToken, saved } = await withSchedule();
        const [next] = saved.schedule.upcoming;
        const dayAfter = new Date(`${next?.occurrence}T12:00:00Z`);
        dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);

        expect(
          await subject.api.changeOccurrence(sessionToken, dayAfter.toISOString().slice(0, 10), { kind: "skip" }),
        ).toEqual({ ok: false, error: "not-an-occurrence" });
      });

      const startedMeeting = async (sessionToken: string) => {
        const started = await subject.api.startMeeting(sessionToken);
        if (!started.ok) throw new Error(started.error);
        return started.value;
      };

      it("starts a Meeting now without Consent, and joins it when asked again", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);

        const started = await subject.api.startMeeting(sessionToken);
        const again = await subject.api.startMeeting(sessionToken);

        expect(started.ok && started.value).toMatchObject({ status: "in-progress", consent: null });
        expect(again).toEqual(started);
      });

      it("records Consent on the Meeting, naming both Members, with you recording", async () => {
        const sessionToken = await signIn();
        const { alex, sam } = await setUpAlexAndSam(sessionToken);
        const started = await startedMeeting(sessionToken);

        const recorded = await subject.api.recordConsent(sessionToken, started.id);

        expect(recorded.ok && recorded.value).toMatchObject({
          id: started.id,
          consent: {
            givenAt: expect.any(String),
            recordingMemberId: alex.id,
            members: [
              { id: alex.id, name: "Alex" },
              { id: sam.id, name: "Sam" },
            ],
          },
        });
        expect(await subject.api.recordConsent(sessionToken, started.id)).toEqual(recorded);
        expect(await subject.api.startMeeting(sessionToken)).toEqual(recorded);
      });

      it("can't record Consent for a Meeting that's already uploaded without it, where the subject can upload one", async () => {
        const { uploadMeeting } = subject;
        if (!uploadMeeting) return;
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const started = await startedMeeting(sessionToken);

        await uploadMeeting(started.id);

        expect(await subject.api.recordConsent(sessionToken, started.id)).toEqual({
          ok: false,
          error: "meeting-not-in-progress",
        });
      });

      const consentedMeeting = async (sessionToken: string) => {
        const started = await startedMeeting(sessionToken);
        await subject.api.recordConsent(sessionToken, started.id);
        return started;
      };

      const slotFor = async (sessionToken: string, meetingId: MeetingId, request?: UploadSlotRequest) => {
        const slot = await subject.api.requestUploadSlot(sessionToken, meetingId, request);
        if (!slot.ok) throw new Error(slot.error);
        return slot.value;
      };

      it("uploads a recording through a slot and confirms it, after which the Meeting is past recording", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const meeting = await consentedMeeting(sessionToken);
        const before = await subject.api.getMeeting(sessionToken, meeting.id);

        const slot = await slotFor(sessionToken, meeting.id);
        const uploaded = await subject.uploadThrough(slot, someAudio);
        const confirmed = await subject.api.confirmUpload(sessionToken, meeting.id);

        expect(before.ok && before.value.status).toBe("in-progress");
        expect(slot).toMatchObject({ method: "PUT", url: expect.any(String), expiresAt: expect.any(String) });
        expect(uploaded).toBe("stored");
        expect(confirmed.ok && confirmed.value).toMatchObject({ id: meeting.id, status: "uploaded" });
        const after = await subject.api.getMeeting(sessionToken, meeting.id);
        expect(after.ok && after.value.id).toBe(meeting.id);
        expect(["uploaded", "processing", "summarized", "failed"]).toContain(after.ok && after.value.status);
        expect(await subject.api.confirmUpload(sessionToken, meeting.id)).toEqual(after);
        expect(await subject.api.requestUploadSlot(sessionToken, meeting.id)).toEqual({
          ok: false,
          error: "meeting-not-in-progress",
        });
        expect(await subject.api.recordConsent(sessionToken, meeting.id)).toEqual(after);
      });

      it("refuses an upload slot for a Meeting without Consent", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const started = await startedMeeting(sessionToken);

        expect(await subject.api.requestUploadSlot(sessionToken, started.id)).toEqual({
          ok: false,
          error: "consent-missing",
        });
        expect(await subject.api.confirmUpload(sessionToken, started.id)).toEqual({
          ok: false,
          error: "consent-missing",
        });
      });

      it("won't confirm an upload before audio arrives, or when the audio is empty", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const meeting = await consentedMeeting(sessionToken);

        const beforeAudio = await subject.api.confirmUpload(sessionToken, meeting.id);
        await subject.uploadThrough(await slotFor(sessionToken, meeting.id), new Uint8Array());
        const afterEmptyAudio = await subject.api.confirmUpload(sessionToken, meeting.id);

        expect(beforeAudio).toEqual({ ok: false, error: "audio-not-uploaded" });
        expect(afterEmptyAudio).toEqual({ ok: false, error: "audio-not-uploaded" });
        const stillRecording = await subject.api.getMeeting(sessionToken, meeting.id);
        expect(stillRecording.ok && stillRecording.value.status).toBe("in-progress");
      });

      it("refuses audio over the cap, and takes nothing more through its slot", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        const slot = await slotFor(alex, id);
        await subject.uploadThrough(slot, new Uint8Array(MAX_AUDIO_BYTES + 1));

        expect(await api.confirmUpload(alex, id)).toEqual({ ok: false, error: "audio-too-large" });
        await subject.uploadThrough(slot, someAudio);
        expect(await api.confirmUpload(alex, id)).toEqual({ ok: false, error: "audio-not-uploaded" });
        expect((await slotFor(alex, id)).url).not.toBe(slot.url);
      });

      it("opens no slot for a request that follows the one whose audio was refused as over the cap", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        const refused = await slotFor(alex, id, { after: 0 });
        await subject.uploadThrough(refused, new Uint8Array(MAX_AUDIO_BYTES + 1));
        await api.confirmUpload(alex, id);

        expect(await api.requestUploadSlot(alex, id, { after: refused.slotNumber })).toEqual(err("upload-slot-changed"));
        const meeting = await api.getMeeting(alex, id);
        if (!meeting.ok) throw new Error(meeting.error);
        await subject.uploadThrough(await slotFor(alex, id, { after: meeting.value.uploadSlotNumber }), someAudio);
        expect(await api.confirmUpload(alex, id)).toMatchObject({ ok: true, value: { status: "uploaded" } });
      });

      it("lets a Meeting be ended straight after its audio is refused as over the cap", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        await subject.uploadThrough(await slotFor(alex, id), new Uint8Array(MAX_AUDIO_BYTES + 1));
        await api.confirmUpload(alex, id);

        expect(await api.endMeeting(alex, id)).toMatchObject({ ok: true, value: { status: "ended" } });
      });

      it("starts a new slot from no audio, so an earlier slot's upload isn't confirmed through it", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        await subject.uploadThrough(await slotFor(alex, id), someAudio);
        await slotFor(alex, id);

        expect(await api.confirmUpload(alex, id)).toEqual({ ok: false, error: "audio-not-uploaded" });
      });

      it("refuses an upload through a slot it never handed out", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const slot = await slotFor(sessionToken, (await consentedMeeting(sessionToken)).id);

        expect(await subject.uploadThrough({ ...slot, url: slot.url.replace(/slot=\d+/, "slot=999") }, someAudio)).toBe(
          "refused",
        );
      });

      it("refuses to start a sixth Meeting in a day, and still joins the fifth while it's in progress", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        for (let started = 0; started < MAX_MEETINGS_PER_DAY - 1; started += 1) {
          const meeting = await consentedMeeting(sessionToken);
          await subject.uploadThrough(await slotFor(sessionToken, meeting.id), someAudio);
          await subject.api.confirmUpload(sessionToken, meeting.id);
        }
        const fifth = await consentedMeeting(sessionToken);

        expect(await subject.api.startMeeting(sessionToken)).toEqual({
          ok: true,
          value: expect.objectContaining({ id: fifth.id }),
        });
        await subject.uploadThrough(await slotFor(sessionToken, fifth.id), someAudio);
        await subject.api.confirmUpload(sessionToken, fifth.id);
        expect(await subject.api.startMeeting(sessionToken)).toEqual({ ok: false, error: "too-many-meetings-today" });
      });

      const THREE_HOURS_MS = 3 * 60 * 60_000;

      it("ends a Meeting still in progress after three hours: it takes no Consent, isn't a past Meeting and lets another start, where time can pass", async () => {
        const { api, timePasses } = subject;
        if (!timePasses) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await startedMeeting(alex);
        timePasses(THREE_HOURS_MS - 1);
        expect(await api.getMeeting(alex, id)).toMatchObject({ value: { status: "in-progress" } });
        timePasses(1);

        expect(await api.getMeeting(alex, id)).toMatchObject({ value: { status: "ended" } });
        expect(await api.recordConsent(alex, id)).toEqual({ ok: false, error: "meeting-not-in-progress" });
        expect(await api.getAgenda(alex)).toMatchObject({ value: { meeting: { kind: "unscheduled" } } });
        expect(await api.listPastMeetings(alex)).toEqual({ ok: true, value: { meetings: [], nextBefore: null } });
        const next = await api.startMeeting(alex);
        expect(next.ok && next.value.id).not.toBe(id);
      });

      it("keeps a Meeting in progress while its own upload slot is open, then takes its late recording beside a newer one, where time can pass", async () => {
        const { api, timePasses } = subject;
        if (!timePasses) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const late = await consentedMeeting(alex);
        timePasses(THREE_HOURS_MS - 1);
        await slotFor(alex, late.id);
        timePasses(1);
        expect(await api.startMeeting(alex)).toMatchObject({ value: { id: late.id } });
        timePasses(UPLOAD_SLOT_LIFETIME_MS);

        const newer = await consentedMeeting(alex);
        timePasses(THREE_HOURS_MS - 1);
        const slot = await slotFor(alex, late.id);
        expect(await api.startMeeting(alex)).toMatchObject({ value: { id: newer.id } });
        timePasses(1);
        expect(await api.getMeeting(alex, newer.id)).toMatchObject({ value: { status: "ended" } });

        expect(await subject.uploadThrough(slot, someAudio)).toBe("stored");
        expect(await api.confirmUpload(alex, late.id)).toMatchObject({ value: { id: late.id, status: "uploaded" } });
      });

      it("ends a Meeting six hours after it started though its upload slot is open, and still takes the recording, where time can pass", async () => {
        const { api, timePasses } = subject;
        if (!timePasses) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        timePasses(THREE_HOURS_MS - 1);
        for (let renewed = 0; renewed < 12; renewed += 1) {
          await slotFor(alex, id);
          timePasses(UPLOAD_SLOT_LIFETIME_MS - 1);
        }
        const slot = await slotFor(alex, id);
        expect(await api.getMeeting(alex, id)).toMatchObject({ value: { status: "in-progress" } });
        timePasses(UPLOAD_SLOT_LIFETIME_MS - 1);

        expect(await api.getMeeting(alex, id)).toMatchObject({ value: { status: "ended" } });
        expect(await subject.uploadThrough(slot, someAudio)).toBe("stored");
        expect(await api.confirmUpload(alex, id)).toMatchObject({ value: { id, status: "uploaded" } });
      });

      it("ends a Meeting nobody recorded when asked, answers the same when asked again, and lets another start", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await startedMeeting(alex);

        const ended = await api.endMeeting(alex, id);

        expect(ended).toMatchObject({ value: { id, status: "ended" } });
        expect(await api.endMeeting(alex, id)).toEqual(ended);
        expect(await api.getMeeting(alex, id)).toEqual(ended);
        expect(await api.getAgenda(alex)).toMatchObject({ value: { meeting: { kind: "unscheduled" } } });
        expect((await startedMeeting(alex)).id).not.toBe(id);
      });

      it("ends a Meeting at once when its recording is discarded, and takes no recording for it afterwards", async () => {
        const { api, onAnotherPhone } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        const { slotNumber } = await slotFor(alex, id);

        const discarded = await api.discardRecording(alex, id, slotNumber);

        expect(discarded).toMatchObject({ ok: true, value: { id, status: "ended" } });
        expect(await api.discardRecording(alex, id, slotNumber)).toEqual(discarded);
        expect(await api.requestUploadSlot(alex, id)).toEqual({ ok: false, error: "recording-discarded" });
        expect(await api.confirmUpload(alex, id)).toEqual({ ok: false, error: "recording-discarded" });
        expect(await onAnotherPhone.requestUploadSlot(alex, id)).toEqual({ ok: false, error: "recording-discarded" });
        expect(await onAnotherPhone.confirmUpload(alex, id)).toEqual({ ok: false, error: "recording-discarded" });
        expect((await startedMeeting(alex)).id).not.toBe(id);
      });

      it("discards no recording older than the Meeting's newest, nor one Lovekeep already has, nor any without Consent", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await startedMeeting(alex);
        expect(await api.discardRecording(alex, id, 0)).toEqual({ ok: false, error: "consent-missing" });
        await consentedMeeting(alex);
        const older = await slotFor(alex, id);
        const newer = await slotFor(alex, id);

        expect(await api.discardRecording(alex, id, older.slotNumber)).toEqual({ ok: false, error: "upload-slot-changed" });
        await subject.uploadThrough(newer, someAudio);
        expect((await api.confirmUpload(alex, id)).ok).toBe(true);
        expect(await api.discardRecording(alex, id, newer.slotNumber)).toEqual({ ok: false, error: "meeting-not-in-progress" });
      });

      it("discards a recording by its first slot, however many it has had, and leaves a newer one alone when its slot is asked for late", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        const older = await slotFor(alex, id);
        const newer = await slotFor(alex, id);
        await api.requestUploadSlot(alex, id, { recording: newer.slotNumber });
        await api.requestUploadSlot(alex, id, { recording: older.slotNumber });

        expect(await api.discardRecording(alex, id, older.slotNumber)).toEqual(err("upload-slot-changed"));
        expect(await api.discardRecording(alex, id, newer.slotNumber)).toMatchObject({ ok: true, value: { status: "ended" } });
      });

      it("opens a slot only for a request that follows the newest one, so a late request changes nothing", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        expect(await api.getMeeting(alex, id)).toMatchObject({ value: { uploadSlotNumber: 0 } });
        const { slotNumber } = await slotFor(alex, id, { after: 0 });
        expect(await api.getMeeting(alex, id)).toMatchObject({ value: { uploadSlotNumber: slotNumber } });
        const inUse = await slotFor(alex, id, { recording: slotNumber, after: slotNumber });
        await subject.uploadThrough(inUse, someAudio);

        for (const after of [0, slotNumber, inUse.slotNumber + 1]) {
          expect(await api.requestUploadSlot(alex, id, { after })).toEqual(err("upload-slot-changed"));
        }

        expect(await api.confirmUpload(alex, id)).toMatchObject({ ok: true, value: { status: "uploaded" } });
      });

      it("discards a recording Lovekeep refused as over the cap, and one no slot was asked for", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const refused = await consentedMeeting(alex);
        const slot = await slotFor(alex, refused.id);
        await subject.uploadThrough(slot, new Uint8Array(MAX_AUDIO_BYTES + 1));
        await api.confirmUpload(alex, refused.id);

        expect((await api.discardRecording(alex, refused.id, slot.slotNumber)).ok).toBe(true);
        expect((await api.discardRecording(alex, (await consentedMeeting(alex)).id, 0)).ok).toBe(true);
      });

      it("starts a sixth Meeting after five whose recordings were discarded", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        for (let started = 0; started < MAX_MEETINGS_PER_DAY; started += 1) {
          await api.discardRecording(alex, (await consentedMeeting(alex)).id, 0);
        }

        expect((await api.startMeeting(alex)).ok).toBe(true);
      });

      it("ends a Meeting at once when its own phone says its open slot is unused, and still takes its recording", async () => {
        const { api, onAnotherPhone } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        const slot = await slotFor(alex, id);
        const unused = { unusedSlotNumber: slot.slotNumber };

        expect(await onAnotherPhone.endMeeting(alex, id, unused)).toEqual(err("recording-under-way"));
        expect(await api.endMeeting(alex, id, { unusedSlotNumber: slot.slotNumber - 1 })).toEqual(err("recording-under-way"));
        expect(await api.endMeeting(alex, id, unused)).toMatchObject({ ok: true, value: { status: "ended" } });

        await subject.uploadThrough(slot, someAudio);
        expect(await api.confirmUpload(alex, id)).toMatchObject({ ok: true, value: { status: "uploaded" } });
      });

      it("won't end a Meeting while its upload slot is open, nor once it's uploaded", async () => {
        const { api } = subject;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        const slot = await slotFor(alex, id);

        expect(await api.endMeeting(alex, id)).toEqual({ ok: false, error: "recording-under-way" });
        expect(await api.getMeeting(alex, id)).toMatchObject({ value: { status: "in-progress" } });
        await subject.uploadThrough(slot, someAudio);
        await api.confirmUpload(alex, id);
        expect(await api.endMeeting(alex, id)).toEqual({ ok: false, error: "meeting-not-in-progress" });
      });

      it("ends a Meeting by hand once its upload slot has closed, and still takes its recording, where time can pass", async () => {
        const { api, timePasses } = subject;
        if (!timePasses) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        const { id } = await consentedMeeting(alex);
        await slotFor(alex, id);
        timePasses(UPLOAD_SLOT_LIFETIME_MS);

        expect(await api.endMeeting(alex, id)).toMatchObject({ value: { id, status: "ended" } });
        await subject.uploadThrough(await slotFor(alex, id), someAudio);
        expect(await api.confirmUpload(alex, id)).toMatchObject({ value: { id, status: "uploaded" } });
      });

      it("can't end a Meeting that isn't stored, before setup, or signed out", async () => {
        const { api } = subject;
        const alex = await signIn();
        expect(await api.endMeeting(alex, someMeetingId)).toEqual({ ok: false, error: "household-not-set-up" });
        await setUpAlexAndSam(alex);

        expect(await api.endMeeting(alex, someMeetingId)).toEqual({ ok: false, error: "meeting-not-found" });
        expect(await api.endMeeting("made-up", someMeetingId)).toEqual({ ok: false, error: "signed-out" });
      });

      it("keeps the Topics a Consent revealed on the Agenda after its Meeting ends, where time can pass", async () => {
        const { api, timePasses } = subject;
        if (!timePasses) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        await api.addTopic(alex, { text: "Surprise", private: true });
        await consentedMeeting(alex);
        timePasses(THREE_HOURS_MS);

        const after = await api.getAgenda(alex);
        expect(after).toMatchObject({ value: { meeting: { kind: "unscheduled" } } });
        expect(after.ok && after.value.sections[0]).toMatchObject({ topics: [{ text: "Surprise" }] });
      });

      it("doesn't count Meetings nobody agreed to record towards the day's five, where time can pass", async () => {
        const { api, timePasses } = subject;
        if (!timePasses) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        for (let started = 0; started < MAX_MEETINGS_PER_DAY; started += 1) {
          await api.startMeeting(alex);
          timePasses(THREE_HOURS_MS);
        }

        const sixth = await consentedMeeting(alex);

        expect((await api.requestUploadSlot(alex, sixth.id)).ok).toBe(true);
      });

      it("counts ended Meetings with Consent towards the day's five, where time can pass", async () => {
        const { api, timePasses } = subject;
        if (!timePasses) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        for (let started = 0; started < MAX_MEETINGS_PER_DAY; started += 1) {
          await consentedMeeting(alex);
          timePasses(THREE_HOURS_MS);
        }

        expect(await api.startMeeting(alex)).toEqual({ ok: false, error: "too-many-meetings-today" });
      });

      it("takes only the first recording confirmed until the Household subscribes, where subscriptions can change and time can pass", async () => {
        const { api, timePasses, setSubscribed } = subject;
        if (!timePasses || !setSubscribed) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        setSubscribed(false);
        const late = await consentedMeeting(alex);
        timePasses(THREE_HOURS_MS);
        const newer = await consentedMeeting(alex);
        for (const { id } of [late, newer]) await subject.uploadThrough(await slotFor(alex, id), someAudio);

        expect((await api.confirmUpload(alex, newer.id)).ok).toBe(true);
        expect(await api.confirmUpload(alex, late.id)).toEqual({ ok: false, error: "no-entitlement" });
        expect(await api.requestUploadSlot(alex, late.id)).toEqual({ ok: false, error: "no-entitlement" });
        setSubscribed(true);
        expect(await api.confirmUpload(alex, late.id)).toEqual({ ok: false, error: "audio-not-uploaded" });
        await subject.uploadThrough(await slotFor(alex, late.id), someAudio);
        expect((await api.confirmUpload(alex, late.id)).ok).toBe(true);
      });

      it("lets a Meeting be ended straight after its recording is refused without an Entitlement, where subscriptions can change and time can pass", async () => {
        const { api, timePasses, setSubscribed } = subject;
        if (!timePasses || !setSubscribed) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        setSubscribed(false);
        const free = await consentedMeeting(alex);
        timePasses(THREE_HOURS_MS);
        const refused = await consentedMeeting(alex);
        for (const { id } of [free, refused]) await subject.uploadThrough(await slotFor(alex, id), someAudio);
        await api.confirmUpload(alex, free.id);

        expect(await api.confirmUpload(alex, refused.id)).toEqual({ ok: false, error: "no-entitlement" });
        expect(await api.endMeeting(alex, refused.id)).toMatchObject({ ok: true, value: { status: "ended" } });
      });

      const summarizedMeeting = async (sessionToken: string) => {
        const meeting = await consentedMeeting(sessionToken);
        await subject.uploadThrough(await slotFor(sessionToken, meeting.id), someAudio);
        await subject.api.confirmUpload(sessionToken, meeting.id);
        await subject.finishProcessing?.(meeting.id);
        return meeting;
      };

      it("lists past Meetings with their status, leaving out the one in progress", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const summarized = await summarizedMeeting(sessionToken);
        await consentedMeeting(sessionToken);

        expect(await subject.api.listPastMeetings(sessionToken)).toEqual({
          ok: true,
          value: { meetings: [expect.objectContaining({ id: summarized.id, status: "summarized" })], nextBefore: null },
        });
        expect(await subject.api.listPastMeetings(sessionToken, summarized.startedAt)).toEqual({
          ok: true,
          value: { meetings: [], nextBefore: null },
        });
      });

      it("follows nextBefore from a full page to the last one, where the subject can hold many Meetings", async () => {
        const { holdPastMeetings } = subject;
        if (!holdPastMeetings) return;
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        await holdPastMeetings(PAST_MEETINGS_PAGE_SIZE + 1);

        const first = await subject.api.listPastMeetings(sessionToken);
        if (!first.ok || first.value.nextBefore === null) throw new Error("A full first page should point to the next");
        const last = await subject.api.listPastMeetings(sessionToken, first.value.nextBefore);

        expect(first.value.meetings).toHaveLength(PAST_MEETINGS_PAGE_SIZE);
        expect(last.ok && last.value.meetings).toHaveLength(1);
        expect(last.ok && last.value.nextBefore).toBeNull();
        const firstIds = new Set(first.value.meetings.map(({ id }) => id));
        expect(last.ok && last.value.meetings.every(({ id }) => !firstIds.has(id))).toBe(true);
      });

      const subjectCanFailProcessing = () =>
        subject.failProcessing !== undefined || subject.untranscribableAudio !== undefined;
      const failedMeeting = async (sessionToken: string) => {
        const meeting = await consentedMeeting(sessionToken);
        await subject.uploadThrough(await slotFor(sessionToken, meeting.id), subject.untranscribableAudio ?? someAudio);
        await subject.api.confirmUpload(sessionToken, meeting.id);
        await subject.failProcessing?.(meeting.id, "transcription-failed");
        return meeting;
      };

      it("retries a failed Meeting as uploaded, where the subject can fail one", async () => {
        if (!subjectCanFailProcessing()) return;
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const meeting = await failedMeeting(sessionToken);

        expect(await subject.api.listPastMeetings(sessionToken)).toEqual({
          ok: true,
          value: { meetings: [expect.objectContaining({ status: "failed", failureReason: "transcription-failed" })], nextBefore: null },
        });
        expect(await subject.api.retryProcessing(sessionToken, meeting.id)).toEqual({
          ok: true,
          value: expect.objectContaining({ id: meeting.id, status: "uploaded", failureReason: null }),
        });
      });

      it("refuses too-many-attempts once processing failed as many times as it may, where the subject can fail one", async () => {
        if (!subjectCanFailProcessing()) return;
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const meeting = await failedMeeting(sessionToken);
        for (let attempts = 1; attempts < MAX_PROCESSING_ATTEMPTS; attempts += 1) {
          await subject.api.retryProcessing(sessionToken, meeting.id);
          await subject.failProcessing?.(meeting.id, "transcription-failed");
        }

        expect(await subject.api.retryProcessing(sessionToken, meeting.id)).toEqual({
          ok: false,
          error: "too-many-attempts",
        });
      });

      it("refuses audio-gone for a Meeting whose audio processing deleted, where the subject can fail one so", async () => {
        const { failProcessing } = subject;
        if (!failProcessing) return;
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const meeting = await consentedMeeting(sessionToken);
        await failProcessing(meeting.id, "audio-missing");

        expect(await subject.api.retryProcessing(sessionToken, meeting.id)).toEqual({ ok: false, error: "audio-gone" });
      });

      it("doesn't spend the free Meeting on a failed one, and won't retry that once another took it, where subscriptions can change", async () => {
        const { api, failProcessing, setSubscribed } = subject;
        if (!failProcessing || !setSubscribed) return;
        const alex = await signIn();
        await setUpAlexAndSam(alex);
        setSubscribed(false);
        const failed = await failedMeeting(alex);
        const free = await consentedMeeting(alex);
        await subject.uploadThrough(await slotFor(alex, free.id), someAudio);

        expect(await api.confirmUpload(alex, free.id)).toMatchObject({ value: { status: "uploaded" } });
        expect(await api.retryProcessing(alex, failed.id)).toEqual({ ok: false, error: "no-entitlement" });
        expect(await api.getMeeting(alex, failed.id)).toMatchObject({ value: { status: "failed" } });
        setSubscribed(true);
        expect(await api.retryProcessing(alex, failed.id)).toMatchObject({ value: { status: "uploaded" } });
      });

      it("can't retry a Meeting that hasn't failed", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const meeting = await consentedMeeting(sessionToken);

        expect(await subject.api.retryProcessing(sessionToken, meeting.id)).toEqual({
          ok: false,
          error: "meeting-not-failed",
        });
      });

      it("can't retry a Meeting that isn't stored, before setup, or signed out", async () => {
        const sessionToken = await signIn();
        expect(await subject.api.retryProcessing(sessionToken, someMeetingId)).toEqual({
          ok: false,
          error: "household-not-set-up",
        });
        await setUpAlexAndSam(sessionToken);

        expect(await subject.api.retryProcessing(sessionToken, someMeetingId)).toEqual({
          ok: false,
          error: "meeting-not-found",
        });
        expect(await subject.api.retryProcessing("made-up", someMeetingId)).toEqual({ ok: false, error: "signed-out" });
      });

      it("can't list past Meetings before setup, or signed out", async () => {
        expect(await subject.api.listPastMeetings(await signIn())).toEqual({ ok: false, error: "household-not-set-up" });
        expect(await subject.api.listPastMeetings("made-up")).toEqual({ ok: false, error: "signed-out" });
      });

      it("gives a summarized Meeting's Summary, with when it started, and its Transcript", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const meeting = await summarizedMeeting(sessionToken);

        const summary = await subject.api.getSummary(sessionToken, meeting.id);
        const transcript = await subject.api.getTranscript(sessionToken, meeting.id);

        expect(summary.ok && summary.value).toMatchObject({ meetingId: meeting.id, startedAt: meeting.startedAt });
        expect(summary.ok && summary.value.decisions.length).toBeGreaterThan(0);
        expect(transcript.ok && transcript.value.segments.length).toBeGreaterThan(0);
      });

      it("lists a summarized Meeting's ActionItems as open until they're done", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const meeting = await summarizedMeeting(sessionToken);
        const summary = await subject.api.getSummary(sessionToken, meeting.id);
        if (!summary.ok) throw new Error(summary.error);
        const { actionItems } = summary.value;
        expect(actionItems.length).toBeGreaterThan(0);

        expect(await subject.api.listActionItems(sessionToken)).toEqual({
          ok: true,
          value: { actionItems: actionItems.map((actionItem) => ({ ...actionItem, addedByHand: false })) },
        });
        for (const { id } of actionItems) await subject.api.markActionItemDone(sessionToken, id);

        expect(await subject.api.listActionItems(sessionToken)).toEqual({ ok: true, value: { actionItems: [] } });
      });

      it("lists a Meeting's ActionItems first, then those added by hand in the order they were added", async () => {
        const sessionToken = await signIn();
        const { alex, sam } = await setUpAlexAndSam(sessionToken);
        const addByHand = async (text: string, owner: MemberId) => {
          const added = await subject.api.addActionItem(sessionToken, { text, owner, dueOn: null });
          if (!added.ok) throw new Error(added.error);
          return added.value;
        };
        const callTheInsurer = await addByHand("Call the insurer", sam.id);
        const meeting = await summarizedMeeting(sessionToken);
        const bookTheCabin = await addByHand("Book the cabin", alex.id);
        const summary = await subject.api.getSummary(sessionToken, meeting.id);
        if (!summary.ok) throw new Error(summary.error);
        const fromTheMeeting = summary.value.actionItems.map((actionItem) => ({ ...actionItem, addedByHand: false }));

        expect(await subject.api.listActionItems(sessionToken)).toEqual({
          ok: true,
          value: { actionItems: [...fromTheMeeting, callTheInsurer, bookTheCabin] },
        });
      });

      it("gives a Meeting's ActionItem to one Member, then the other, in the list, the Summary and the export", async () => {
        const sessionToken = await signIn();
        const { alex, sam } = await setUpAlexAndSam(sessionToken);
        const meeting = await summarizedMeeting(sessionToken);
        const shown = async () => {
          const listed = await subject.api.listActionItems(sessionToken);
          const summary = await subject.api.getSummary(sessionToken, meeting.id);
          if (!listed.ok || !summary.ok) throw new Error("The Meeting's ActionItems can't be read");
          return { listed: listed.value.actionItems, inSummary: summary.value.actionItems };
        };
        const [given, ...others] = (await shown()).inSummary;
        if (!given) throw new Error("The Meeting has no ActionItem");

        for (const { id: memberId } of [sam, alex]) {
          expect(await subject.api.chooseActionItemOwner(sessionToken, given.id, memberId)).toEqual({ ok: true, value: undefined });

          const inSummary = [{ ...given, owner: { kind: "member", memberId } }, ...others];
          expect(await shown()).toEqual({
            listed: inSummary.map((actionItem) => ({ ...actionItem, addedByHand: false })),
            inSummary,
          });
          const exported = await subject.api.exportHousehold(sessionToken);
          expect(exported.ok && exported.value.sections["actionItems"]).toMatchObject({ chosenOwners: [{ id: given.id, memberId }] });
        }
      });

      it("refuses an owner for one it doesn't hold, one added by hand or someone outside the Household, in that order", async () => {
        const sessionToken = await signIn();
        const { sam } = await setUpAlexAndSam(sessionToken);
        const byHand = await subject.api.addActionItem(sessionToken, { text: "Call the insurer", owner: sam.id, dueOn: null });
        const meeting = await summarizedMeeting(sessionToken);
        const summary = await subject.api.getSummary(sessionToken, meeting.id);
        const fromTheMeeting = summary.ok && summary.value.actionItems[0];
        if (!byHand.ok || !fromTheMeeting) throw new Error("One added by hand and a Meeting's are listed");
        const before = await subject.api.listActionItems(sessionToken);

        for (const [id, error] of [
          [someActionItemId, "action-item-not-found"],
          [byHand.value.id, "action-item-added-by-hand"],
          [fromTheMeeting.id, "member-not-in-household"],
        ] as const) {
          expect(await subject.api.chooseActionItemOwner(sessionToken, id, someMemberId)).toEqual({ ok: false, error });
          expect(await subject.api.listActionItems(sessionToken)).toEqual(before);
        }
      });

      it("refuses to edit or delete a Meeting's ActionItem, which stays as it was", async () => {
        const sessionToken = await signIn();
        const { sam } = await setUpAlexAndSam(sessionToken);
        await summarizedMeeting(sessionToken);
        const before = await subject.api.listActionItems(sessionToken);
        const [fromTheMeeting] = before.ok ? before.value.actionItems : [];
        if (!fromTheMeeting) throw new Error("The Meeting has no ActionItem");
        const refused = { ok: false, error: "action-item-from-a-meeting" };

        expect(
          await subject.api.updateActionItem(sessionToken, fromTheMeeting.id, { text: "Call", owner: sam.id, dueOn: null }),
        ).toEqual(refused);
        expect(await subject.api.removeActionItem(sessionToken, fromTheMeeting.id)).toEqual(refused);
        expect(await subject.api.listActionItems(sessionToken)).toEqual(before);
      });

      it.each(["getSummary", "getTranscript"] as const)("can't %s before the Meeting is summarized", async (call) => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const meeting = await consentedMeeting(sessionToken);

        expect(await subject.api[call](sessionToken, meeting.id)).toEqual({ ok: false, error: "not-summarized" });
      });

      it.each(["getMeeting", "requestUploadSlot", "confirmUpload", "getSummary", "getTranscript"] as const)(
        "can't %s for a Meeting the Household doesn't hold, or before setup",
        async (call) => {
          const beforeSetup = await subject.api[call](await signIn(), someMeetingId);
          const sessionToken = await signIn();
          await setUpAlexAndSam(sessionToken);

          expect(beforeSetup).toEqual({ ok: false, error: "household-not-set-up" });
          expect(await subject.api[call](sessionToken, someMeetingId)).toEqual({ ok: false, error: "meeting-not-found" });
          expect(await subject.api[call]("made-up", someMeetingId)).toEqual({ ok: false, error: "signed-out" });
        },
      );

      it("can't record Consent for a Meeting the Household doesn't hold", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        await subject.api.startMeeting(sessionToken);

        expect(await subject.api.recordConsent(sessionToken, someMeetingId)).toEqual({
          ok: false,
          error: "meeting-not-found",
        });
      });

      it("previews the next Meeting's Agenda with the inbox's Topics as new Topics, holding back your own Private Topic", async () => {
        const { sessionToken, saved } = await withSchedule();
        const added = await subject.api.addTopic(sessionToken, { text: "Plan a weekend away", private: false });
        await subject.api.addTopic(sessionToken, { text: "Feeling stretched at work", private: true });

        expect(await subject.api.getAgenda(sessionToken)).toEqual({
          ok: true,
          value: {
            meeting: { kind: "scheduled", startsAt: saved.schedule.upcoming[0]?.startsAt, timeZone: "America/New_York" },
            sections: [
              { kind: "new-topics", topics: [added.ok && added.value] },
              { kind: "important-dates", importantDates: [] },
            ],
          },
        });
      });

      it("brings up an ImportantDate falling in the next few weeks, on the day it falls", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const on = addDays(todayFor(alexAndSam, subject.now()), 3);
        const [, month, day] = on.split("-").map(Number);
        const added = await subject.api.addImportantDate(sessionToken, { ...momsBirthday, month: month ?? 1, day: day ?? 1 });

        const agenda = await subject.api.getAgenda(sessionToken);

        expect(agenda.ok && agenda.value.sections).toContainEqual({
          kind: "important-dates",
          importantDates: [{ importantDate: added.ok && added.value, on }],
        });
      });

      it("previews an unscheduled Meeting without a schedule, and the Meeting in progress once started", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);

        const before = await subject.api.getAgenda(sessionToken);
        const started = await subject.api.startMeeting(sessionToken);
        const during = await subject.api.getAgenda(sessionToken);
        if (!started.ok) throw new Error(started.error);

        expect(before.ok && before.value.meeting).toEqual({ kind: "unscheduled" });
        expect(during.ok && during.value.meeting).toMatchObject({
          kind: "in-progress",
          meetingId: started.value.id,
          startedAt: started.value.startedAt,
          consented: false,
        });
      });

      it("holds a Meeting on the phone that started it, and keeps the same Member's other phone out until it's over", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const { api, onAnotherPhone } = subject;
        const started = await startedMeeting(sessionToken);
        const heldOnYourOtherPhone = { ok: true, value: { heldOn: { kind: "your-other-phone" } } };

        expect(started.heldOn).toEqual({ kind: "this-phone" });
        expect(await onAnotherPhone.startMeeting(sessionToken)).toEqual(err("on-your-other-phone"));
        expect(await onAnotherPhone.recordConsent(sessionToken, started.id)).toEqual(err("on-your-other-phone"));
        expect(await onAnotherPhone.getMeeting(sessionToken, started.id)).toMatchObject(heldOnYourOtherPhone);
        expect(await onAnotherPhone.getAgenda(sessionToken)).toMatchObject({
          ok: true,
          value: { meeting: { kind: "in-progress", heldOn: { kind: "your-other-phone" } } },
        });

        await api.recordConsent(sessionToken, started.id);
        const slot = await api.requestUploadSlot(sessionToken, started.id);
        if (!slot.ok) throw new Error(slot.error);
        expect(await onAnotherPhone.requestUploadSlot(sessionToken, started.id)).toEqual(err("not-recording-phone"));
        expect(await onAnotherPhone.requestUploadSlot(sessionToken, started.id, { after: 0 })).toEqual(err("not-recording-phone"));
        expect(await onAnotherPhone.getMeeting(sessionToken, started.id)).not.toHaveProperty("value.uploadSlotNumber");
        expect(await onAnotherPhone.confirmUpload(sessionToken, started.id)).toEqual(err("not-recording-phone"));
        expect(await onAnotherPhone.discardRecording(sessionToken, started.id, slot.value.slotNumber)).toEqual(err("not-recording-phone"));

        await subject.uploadThrough(slot.value, someAudio);
        expect(await api.confirmUpload(sessionToken, started.id)).toMatchObject({ ok: true, value: { status: "uploaded" } });
        expect(await onAnotherPhone.requestUploadSlot(sessionToken, started.id)).toEqual(err("meeting-not-in-progress"));
        expect(await onAnotherPhone.confirmUpload(sessionToken, started.id)).toMatchObject({ ok: true, value: { id: started.id } });
        expect(await onAnotherPhone.startMeeting(sessionToken)).toMatchObject({ ok: true, value: { heldOn: { kind: "this-phone" } } });
      });

      it("says in the Agenda once Consent is recorded for the Meeting in progress", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const started = await startedMeeting(sessionToken);
        await subject.api.recordConsent(sessionToken, started.id);

        const agenda = await subject.api.getAgenda(sessionToken);

        expect(agenda.ok && agenda.value.meeting).toMatchObject({
          kind: "in-progress",
          meetingId: started.id,
          consented: true,
        });
      });

      it("has no Agenda before setup", async () => {
        expect(await subject.api.getAgenda(await signIn())).toEqual({ ok: false, error: "household-not-set-up" });
      });

      it.each(["getMeetingSchedule", "startMeeting", "getAgenda"] as const)(
        "treats %s with a session token it never issued as signed out",
        async (call) => {
          expect(await subject.api[call]("made-up")).toEqual({ ok: false, error: "signed-out" });
        },
      );

      it("treats recordConsent with a session token it never issued as signed out", async () => {
        expect(await subject.api.recordConsent("made-up", someMeetingId)).toEqual({ ok: false, error: "signed-out" });
      });
    });

    it("changes the Household's time zone, holds the schedule in it, and has sent its invite when the schedule is set again", async () => {
      const sessionToken = await signIn();
      await setUpAlexAndSam(sessionToken);
      const everyTuesday = { cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" }, time: "19:00" } as const;
      await subject.api.setMeetingSchedule(sessionToken, everyTuesday);

      const updated = await subject.api.updateHousehold(sessionToken, { members: [], timeZone: "Europe/London" });

      expect(updated.ok && updated.value.timeZone).toBe("Europe/London");
      const schedule = await subject.api.getMeetingSchedule(sessionToken);
      expect(schedule.ok && schedule.value).toMatchObject({ timeZone: "Europe/London", time: "19:00" });
      const setAgain = await subject.api.setMeetingSchedule(sessionToken, everyTuesday);
      expect(setAgain.ok && setAgain.value.invites).toBe("unchanged");
    });

    it("can't edit before setup", async () => {
      expect(
        await subject.api.updateHousehold(await signIn(), {
          members: [{ id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alexandra" }],
        }),
      ).toEqual({ ok: false, error: "household-not-set-up" });
    });

    describe("Topics", () => {
      const readyForTopics = async () => {
        const sessionToken = await signIn();
        const { alex, sam } = await setUpAlexAndSam(sessionToken);
        return { sessionToken, alex, sam };
      };

      const add = async (sessionToken: string, text: string, isPrivate = false) => {
        const added = await subject.api.addTopic(sessionToken, { text, private: isPrivate });
        if (!added.ok) throw new Error(`add failed: ${added.error}`);
        return added.value;
      };

      const textsIn = async (sessionToken: string) => {
        const listed = await subject.api.listTopics(sessionToken);
        if (!listed.ok) throw new Error(`list failed: ${listed.error}`);
        return listed.value.topics.map(({ text }) => text);
      };

      it("starts with an empty Topic Inbox", async () => {
        const { sessionToken } = await readyForTopics();

        expect(await subject.api.listTopics(sessionToken)).toEqual({ ok: true, value: { topics: [] } });
      });

      it("adds Topics to the end of the inbox, by the caller", async () => {
        const { sessionToken, alex } = await readyForTopics();

        const added = await subject.api.addTopic(sessionToken, { text: "Plan a weekend away", private: false });
        await add(sessionToken, "Feeling stretched at work", true);

        expect(added).toEqual({
          ok: true,
          value: { id: expect.any(String), text: "Plan a weekend away", private: false, author: alex.id },
        });
        expect(await subject.api.listTopics(sessionToken)).toEqual({
          ok: true,
          value: {
            topics: [
              added.ok && added.value,
              { id: expect.any(String), text: "Feeling stretched at work", private: true, author: alex.id },
            ],
          },
        });
      });

      it("adds a Topic from the partner, whose privacy the caller can't change", async () => {
        const { sessionToken, sam } = await readyForTopics();

        const added = await subject.api.addTopic(sessionToken, { text: "Daycare costs", private: false, author: sam.id });

        expect(added).toEqual({
          ok: true,
          value: { id: expect.any(String), text: "Daycare costs", private: false, author: sam.id },
        });
        if (!added.ok) return;
        expect(await subject.api.updateTopic(sessionToken, added.value.id, { private: true })).toEqual({
          ok: false,
          error: "not-topic-author",
        });
        expect(
          await subject.api.updateTopic(sessionToken, added.value.id, { text: "Daycare next year", private: false }),
        ).toEqual({ ok: true, value: { ...added.value, text: "Daycare next year" } });
      });

      it("refuses a private Topic from the partner, and any from someone outside the Household", async () => {
        const { sessionToken, sam } = await readyForTopics();

        expect(
          await subject.api.addTopic(sessionToken, { text: "Daycare costs", private: true, author: sam.id }),
        ).toEqual({ ok: false, error: "not-topic-author" });
        for (const isPrivate of [false, true]) {
          expect(
            await subject.api.addTopic(sessionToken, { text: "Daycare costs", private: isPrivate, author: someMemberId }),
          ).toEqual({ ok: false, error: "member-not-in-household" });
        }
        expect(await textsIn(sessionToken)).toEqual([]);
      });

      it("refuses a Topic once the inbox is full", async () => {
        const { sessionToken } = await readyForTopics();
        for (let i = 0; i < MAX_OPEN_TOPICS; i++) await add(sessionToken, `Topic ${i}`);

        expect(await subject.api.addTopic(sessionToken, { text: "One more", private: false })).toEqual({
          ok: false,
          error: "topic-inbox-full",
        });
      });

      it("marks a Topic private without changing its text or place", async () => {
        const { sessionToken } = await readyForTopics();
        const daycare = await add(sessionToken, "Daycare");
        await add(sessionToken, "Plan a weekend away");

        expect(await subject.api.updateTopic(sessionToken, daycare.id, { private: true })).toEqual({
          ok: true,
          value: { ...daycare, private: true },
        });
        expect(await textsIn(sessionToken)).toEqual(["Daycare", "Plan a weekend away"]);
      });

      it("refuses Topic text with hidden characters, leaving the inbox as it was", async () => {
        const { sessionToken } = await readyForTopics();
        const daycare = await add(sessionToken, "Daycare");
        const refused = { ok: false, error: "unreachable" };

        expect(
          await subject.api.addTopic(sessionToken, { text: "Daycare \u202Estsoc", private: false }),
        ).toEqual(refused);
        expect(await subject.api.updateTopic(sessionToken, daycare.id, { text: "Daycare\u2028costs" })).toEqual(
          refused,
        );
        expect(await textsIn(sessionToken)).toEqual(["Daycare"]);
      });

      it("edits a Topic's text and marks it private, keeping its place", async () => {
        const { sessionToken } = await readyForTopics();
        const daycare = await add(sessionToken, "Daycare");
        await add(sessionToken, "Plan a weekend away");

        const edited = await subject.api.updateTopic(sessionToken, daycare.id, {
          text: "Daycare costs",
          private: true,
        });

        expect(edited).toEqual({ ok: true, value: { ...daycare, text: "Daycare costs", private: true } });
        expect(await textsIn(sessionToken)).toEqual(["Daycare costs", "Plan a weekend away"]);
      });

      it("removes a Topic", async () => {
        const { sessionToken } = await readyForTopics();
        const daycare = await add(sessionToken, "Daycare costs");
        await add(sessionToken, "Plan a weekend away");

        expect(await subject.api.removeTopic(sessionToken, daycare.id)).toEqual({
          ok: true,
          value: undefined,
        });
        expect(await textsIn(sessionToken)).toEqual(["Plan a weekend away"]);
      });

      it("reorders the inbox", async () => {
        const { sessionToken } = await readyForTopics();
        const daycare = await add(sessionToken, "Daycare costs");
        const weekend = await add(sessionToken, "Plan a weekend away");

        const reordered = await subject.api.reorderTopics(sessionToken, [weekend.id, daycare.id]);

        expect(reordered).toEqual({ ok: true, value: { topics: [weekend, daycare] } });
        expect(await textsIn(sessionToken)).toEqual(["Plan a weekend away", "Daycare costs"]);
      });

      it("refuses an order from an out-of-date inbox, or one naming a Topic twice", async () => {
        const { sessionToken } = await readyForTopics();
        const daycare = await add(sessionToken, "Daycare costs");
        await add(sessionToken, "Plan a weekend away");

        expect(await subject.api.reorderTopics(sessionToken, [daycare.id])).toEqual({
          ok: false,
          error: "order-out-of-date",
        });
        expect(await subject.api.reorderTopics(sessionToken, [daycare.id, daycare.id])).toEqual({ ok: false, error: "unreachable" });
        expect(await textsIn(sessionToken)).toEqual(["Daycare costs", "Plan a weekend away"]);
      });

      it("treats a Topic it doesn't hold as not found", async () => {
        const { sessionToken } = await readyForTopics();
        const daycare = await add(sessionToken, "Daycare costs");
        await subject.api.removeTopic(sessionToken, daycare.id);

        expect(await subject.api.updateTopic(sessionToken, daycare.id, { text: "Back" })).toEqual({
          ok: false,
          error: "topic-not-found",
        });
        expect(await subject.api.removeTopic(sessionToken, daycare.id)).toEqual({
          ok: false,
          error: "topic-not-found",
        });
      });

      it("can't use the Topic Inbox before setup", async () => {
        const sessionToken = await signIn();
        const notSetUp = { ok: false, error: "household-not-set-up" };

        expect(await subject.api.listTopics(sessionToken)).toEqual(notSetUp);
        expect(await subject.api.addTopic(sessionToken, { text: "Daycare", private: false })).toEqual(
          notSetUp,
        );
        expect(await subject.api.updateTopic(sessionToken, someTopicId, { text: "Daycare" })).toEqual(
          notSetUp,
        );
        expect(await subject.api.removeTopic(sessionToken, someTopicId)).toEqual(notSetUp);
        expect(await subject.api.reorderTopics(sessionToken, [])).toEqual(notSetUp);
      });

      it("refuses Topic text with hidden characters before setup as it does after", async () => {
        const sessionToken = await signIn();
        const refused = { ok: false, error: "unreachable" };

        expect(
          await subject.api.addTopic(sessionToken, { text: "Daycare \u202Estsoc", private: false }),
        ).toEqual(refused);
        expect(await subject.api.updateTopic(sessionToken, someTopicId, { text: "Daycare\u2028costs" })).toEqual(
          refused,
        );
      });

      it("treats every Topic call with a session token it never issued as signed out", async () => {
        const signedOut = { ok: false, error: "signed-out" };

        expect(await subject.api.listTopics("made-up")).toEqual(signedOut);
        expect(await subject.api.addTopic("made-up", { text: "Daycare", private: false })).toEqual(
          signedOut,
        );
        expect(await subject.api.updateTopic("made-up", someTopicId, { text: "Daycare" })).toEqual(
          signedOut,
        );
        expect(await subject.api.removeTopic("made-up", someTopicId)).toEqual(signedOut);
        expect(await subject.api.reorderTopics("made-up", [])).toEqual(signedOut);
      });

      it("exports the Topics, in order", async () => {
        const { sessionToken, alex } = await readyForTopics();
        await add(sessionToken, "Plan a weekend away");
        await add(sessionToken, "Feeling stretched at work", true);

        const exported = await subject.api.exportHousehold(sessionToken);

        expect(exported.ok && exported.value.sections["topics"]).toEqual([
          { id: expect.any(String), text: "Plan a weekend away", private: false, author: alex.id, addedAt: expect.any(String) },
          { id: expect.any(String), text: "Feeling stretched at work", private: true, author: alex.id, addedAt: expect.any(String) },
        ]);
      });

      it("deletes the Topics with the Household", async () => {
        const { sessionToken } = await readyForTopics();
        await add(sessionToken, "Plan a weekend away");
        await subject.api.deleteHousehold(sessionToken);

        const next = await signIn();
        await setUpAlexAndSam(next);

        expect(await textsIn(next)).toEqual([]);
      });
    });

    describe("ImportantDates", () => {
      const readyForImportantDates = async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        return sessionToken;
      };

      const add = async (sessionToken: string, date: typeof momsBirthday | typeof wedding) => {
        const added = await subject.api.addImportantDate(sessionToken, date);
        if (!added.ok) throw new Error(`add failed: ${added.error}`);
        return added.value;
      };

      const titlesIn = async (sessionToken: string) => {
        const listed = await subject.api.listImportantDates(sessionToken);
        if (!listed.ok) throw new Error(`list failed: ${listed.error}`);
        return listed.value.importantDates.map(({ title }) => title);
      };

      it("adds, edits and deletes dates", async () => {
        const sessionToken = await readyForImportantDates();
        expect(await titlesIn(sessionToken)).toEqual([]);

        const mom = await add(sessionToken, momsBirthday);
        const anniversary = await add(sessionToken, wedding);
        expect(mom).toEqual({ id: expect.any(String), ...momsBirthday });

        expect(
          await subject.api.updateImportantDate(sessionToken, anniversary.id, {
            ...wedding,
            title: "Our wedding",
          }),
        ).toEqual({ ok: true, value: { ...anniversary, title: "Our wedding" } });
        expect(await subject.api.removeImportantDate(sessionToken, mom.id)).toEqual({
          ok: true,
          value: undefined,
        });
        expect(await titlesIn(sessionToken)).toEqual(["Our wedding"]);
      });

      (MAX_IMPORTANT_DATES < (options.requestsPerMinute ?? Number.POSITIVE_INFINITY) ? it : it.skip)(
        "refuses a date once the Household keeps as many as Lovekeep allows",
        async () => {
          const sessionToken = await readyForImportantDates();
          for (let i = 0; i < MAX_IMPORTANT_DATES; i++) await add(sessionToken, momsBirthday);

          expect(await subject.api.addImportantDate(sessionToken, wedding)).toEqual({
            ok: false,
            error: "too-many-important-dates",
          });
        },
      );

      it("treats a date it doesn't hold as not found", async () => {
        const sessionToken = await readyForImportantDates();
        const mom = await add(sessionToken, momsBirthday);
        await subject.api.removeImportantDate(sessionToken, mom.id);
        const notFound = { ok: false, error: "important-date-not-found" };

        expect(await subject.api.updateImportantDate(sessionToken, mom.id, momsBirthday)).toEqual(
          notFound,
        );
        expect(await subject.api.removeImportantDate(sessionToken, mom.id)).toEqual(notFound);
      });

      it("can't use ImportantDates before setup, nor signed out", async () => {
        const sessionToken = await signIn();

        for (const [token, error] of [
          [sessionToken, "household-not-set-up"],
          ["made-up", "signed-out"],
        ] as const) {
          const refused = { ok: false, error };
          expect(await subject.api.listImportantDates(token)).toEqual(refused);
          expect(await subject.api.addImportantDate(token, momsBirthday)).toEqual(refused);
          expect(
            await subject.api.updateImportantDate(token, someImportantDateId, momsBirthday),
          ).toEqual(refused);
          expect(await subject.api.removeImportantDate(token, someImportantDateId)).toEqual(refused);
        }
      });

      it("exports the dates, and deletes them with the Household", async () => {
        const sessionToken = await readyForImportantDates();
        const mom = await add(sessionToken, momsBirthday);

        const exported = await subject.api.exportHousehold(sessionToken);
        expect(exported.ok && exported.value.sections["importantDates"]).toEqual([
          { ...mom, addedAt: expect.any(String) },
        ]);

        await subject.api.deleteHousehold(sessionToken);
        const next = await signIn();
        await setUpAlexAndSam(next);
        expect(await titlesIn(next)).toEqual([]);
      });
    });

    describe("ActionItems", () => {
      const readyForActionItems = async () => {
        const sessionToken = await signIn();
        const { alex, sam } = await setUpAlexAndSam(sessionToken);
        return { sessionToken, alex, callTheInsurer: { text: "Call the insurer", owner: sam.id, dueOn: "2026-12-01" } };
      };

      const openIn = async (sessionToken: string) => {
        const listed = await subject.api.listActionItems(sessionToken);
        if (!listed.ok) throw new Error(`list failed: ${listed.error}`);
        return listed.value.actionItems;
      };

      it("adds one by hand with no Meeting behind it, marks it done and reopens it", async () => {
        const { sessionToken, callTheInsurer } = await readyForActionItems();
        const done = { ok: true, value: undefined };

        const added = await subject.api.addActionItem(sessionToken, callTheInsurer);

        if (!added.ok) throw new Error(added.error);
        expect(added.value).toEqual({
          ...callTheInsurer,
          id: expect.any(String),
          owner: { kind: "member", memberId: callTheInsurer.owner },
          addedByHand: true,
        });
        expect(await openIn(sessionToken)).toEqual([added.value]);
        expect(await subject.api.markActionItemDone(sessionToken, added.value.id)).toEqual(done);
        expect(await subject.api.markActionItemDone(sessionToken, added.value.id)).toEqual(done);
        expect(await openIn(sessionToken)).toEqual([]);
        expect(await subject.api.reopenActionItem(sessionToken, added.value.id)).toEqual(done);
        expect(await subject.api.reopenActionItem(sessionToken, added.value.id)).toEqual(done);
        expect(await openIn(sessionToken)).toEqual([added.value]);
      });

      it("edits one added by hand where it stands, leaving it done if it was", async () => {
        const { sessionToken, alex, callTheInsurer } = await readyForActionItems();
        const added = await subject.api.addActionItem(sessionToken, callTheInsurer);
        const last = await subject.api.addActionItem(sessionToken, { ...callTheInsurer, text: "Book the cabin" });
        if (!added.ok || !last.ok) throw new Error("The ActionItems weren't added");
        const replacement = { text: "Call the bank", owner: alex.id, dueOn: null };
        const callTheBank = { ...added.value, ...replacement, owner: { kind: "member", memberId: alex.id } };

        expect(await subject.api.updateActionItem(sessionToken, added.value.id, replacement)).toEqual({
          ok: true,
          value: callTheBank,
        });
        expect(await openIn(sessionToken)).toEqual([callTheBank, last.value]);

        await subject.api.markActionItemDone(sessionToken, added.value.id);
        expect((await subject.api.updateActionItem(sessionToken, added.value.id, replacement)).ok).toBe(true);
        expect(await openIn(sessionToken)).toEqual([last.value]);
      });

      it("deletes one added by hand, and leaves nothing of it in the export even when it was done", async () => {
        const { sessionToken, callTheInsurer } = await readyForActionItems();
        const added = await subject.api.addActionItem(sessionToken, callTheInsurer);
        if (!added.ok) throw new Error(added.error);
        await subject.api.markActionItemDone(sessionToken, added.value.id);

        expect(await subject.api.removeActionItem(sessionToken, added.value.id)).toEqual({ ok: true, value: undefined });

        const exported = await subject.api.exportHousehold(sessionToken);
        expect(exported.ok && exported.value.sections["actionItems"]).toEqual({ addedByHand: [], done: [], chosenOwners: [] });
        expect(await subject.api.removeActionItem(sessionToken, added.value.id)).toEqual({
          ok: false,
          error: "action-item-not-found",
        });
      });

      it("refuses an owner outside the Household, and an ActionItem it doesn't hold", async () => {
        const { sessionToken, callTheInsurer } = await readyForActionItems();
        const notFound = { ok: false, error: "action-item-not-found" };

        expect(await subject.api.addActionItem(sessionToken, { ...callTheInsurer, owner: someMemberId })).toEqual({
          ok: false,
          error: "member-not-in-household",
        });
        const added = await subject.api.addActionItem(sessionToken, callTheInsurer);
        if (!added.ok) throw new Error(added.error);
        expect(
          await subject.api.updateActionItem(sessionToken, added.value.id, { ...callTheInsurer, owner: someMemberId }),
        ).toEqual({ ok: false, error: "member-not-in-household" });
        expect(await openIn(sessionToken)).toEqual([added.value]);
        expect(await subject.api.updateActionItem(sessionToken, someActionItemId, callTheInsurer)).toEqual(notFound);
        expect(await subject.api.removeActionItem(sessionToken, someActionItemId)).toEqual(notFound);
        expect(await subject.api.markActionItemDone(sessionToken, someActionItemId)).toEqual(notFound);
        expect(await subject.api.reopenActionItem(sessionToken, someActionItemId)).toEqual(notFound);
      });

      it("refuses one more once the list is full, until one is done or deleted", async () => {
        const { sessionToken, callTheInsurer } = await readyForActionItems();
        for (let i = 0; i < MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND; i++) {
          await subject.api.addActionItem(sessionToken, callTheInsurer);
        }

        expect(await subject.api.addActionItem(sessionToken, callTheInsurer)).toEqual({
          ok: false,
          error: "too-many-action-items-added-by-hand",
        });

        const [first, second] = await openIn(sessionToken);
        if (!first || !second) throw new Error("The list is empty");
        await subject.api.markActionItemDone(sessionToken, first.id);
        expect((await subject.api.addActionItem(sessionToken, callTheInsurer)).ok).toBe(true);
        expect((await subject.api.addActionItem(sessionToken, callTheInsurer)).ok).toBe(false);
        await subject.api.removeActionItem(sessionToken, second.id);
        expect((await subject.api.addActionItem(sessionToken, callTheInsurer)).ok).toBe(true);
      });

      it("can't be used before setup, nor signed out", async () => {
        const sessionToken = await signIn();

        for (const [token, error] of [
          [sessionToken, "household-not-set-up"],
          ["made-up", "signed-out"],
        ] as const) {
          const refused = { ok: false, error };
          expect(await subject.api.listActionItems(token)).toEqual(refused);
          expect(await subject.api.addActionItem(token, { text: "Call", owner: someMemberId, dueOn: null })).toEqual(refused);
          expect(
            await subject.api.updateActionItem(token, someActionItemId, { text: "Call", owner: someMemberId, dueOn: null }),
          ).toEqual(refused);
          expect(await subject.api.removeActionItem(token, someActionItemId)).toEqual(refused);
          expect(await subject.api.chooseActionItemOwner(token, someActionItemId, someMemberId)).toEqual(refused);
          expect(await subject.api.markActionItemDone(token, someActionItemId)).toEqual(refused);
          expect(await subject.api.reopenActionItem(token, someActionItemId)).toEqual(refused);
        }
      });

      it("exports those done in the order they were done, whatever order they were added", async () => {
        const { sessionToken, callTheInsurer } = await readyForActionItems();
        const first = await subject.api.addActionItem(sessionToken, callTheInsurer);
        const second = await subject.api.addActionItem(sessionToken, callTheInsurer);
        if (!first.ok || !second.ok) throw new Error("The ActionItems weren't added");

        await subject.api.markActionItemDone(sessionToken, second.value.id);
        await untilTheClockMoves();
        await subject.api.markActionItemDone(sessionToken, first.value.id);

        const exported = await subject.api.exportHousehold(sessionToken);
        expect(exported.ok && exported.value.sections["actionItems"]).toMatchObject({
          done: [{ id: second.value.id }, { id: first.value.id }],
        });
      });

      it("exports those added by hand and those done, and deletes them with the Household", async () => {
        const { sessionToken, callTheInsurer } = await readyForActionItems();
        const added = await subject.api.addActionItem(sessionToken, callTheInsurer);
        if (!added.ok) throw new Error(added.error);
        await subject.api.markActionItemDone(sessionToken, added.value.id);

        const exported = await subject.api.exportHousehold(sessionToken);
        expect(exported.ok && exported.value.sections["actionItems"]).toEqual({
          addedByHand: [
            {
              ...callTheInsurer,
              id: added.value.id,
              owner: { kind: "member", memberId: callTheInsurer.owner },
              addedAt: expect.any(String),
            },
          ],
          done: [{ id: added.value.id, doneAt: expect.any(String) }],
          chosenOwners: [],
        });

        await subject.api.deleteHousehold(sessionToken);
        const next = await signIn();
        await setUpAlexAndSam(next);
        expect(await openIn(next)).toEqual([]);
      });
    });

    describe("devices", () => {
      const thisPhone = DeviceToken.parse("ExponentPushToken[this-phone]");

      const devicesExported = async (sessionToken: string) => {
        const exported = await subject.api.exportHousehold(sessionToken);
        if (!exported.ok) throw new Error(`export failed: ${exported.error}`);
        return exported.value.sections["devices"];
      };

      it("registers this phone, which the export then lists without its token, and unregisters it", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);

        expect(await subject.api.registerDeviceToken(sessionToken, thisPhone)).toEqual({ ok: true, value: undefined });
        expect(await devicesExported(sessionToken)).toEqual([{ registeredAt: expect.any(String) }]);

        expect(await subject.api.unregisterDeviceToken(sessionToken, thisPhone)).toEqual({ ok: true, value: undefined });
        expect(await devicesExported(sessionToken)).toEqual([]);
      });

      it("moves this phone to whoever registers it last", async () => {
        const apple = await signIn("apple");
        await setUpAlexAndSam(apple);
        const google = await signIn("google");
        await subject.api.setUpHousehold(google, { yourName: "Jo", otherMembers: [{ name: "Kai" }], language: "en", timeZone: "America/New_York" });

        await subject.api.registerDeviceToken(apple, thisPhone);
        await subject.api.registerDeviceToken(google, thisPhone);

        expect(await devicesExported(apple)).toEqual([]);
        expect(await devicesExported(google)).toEqual([{ registeredAt: expect.any(String) }]);
      });

      it("answers done when unregistering a token this Member doesn't hold", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);

        expect(await subject.api.unregisterDeviceToken(sessionToken, thisPhone)).toEqual({ ok: true, value: undefined });
      });

      it("can't register or unregister before setup, nor signed out", async () => {
        const sessionToken = await signIn();
        for (const [token, error] of [
          [sessionToken, "household-not-set-up"],
          ["made-up", "signed-out"],
        ] as const) {
          expect(await subject.api.registerDeviceToken(token, thisPhone)).toEqual({ ok: false, error });
          expect(await subject.api.unregisterDeviceToken(token, thisPhone)).toEqual({ ok: false, error });
        }
      });
    });
  });
};
