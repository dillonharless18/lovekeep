import {
  EXPORTS_PER_MINUTE,
  MAX_OPEN_TOPICS,
  MemberId,
  TopicId,
  type HouseholdSetup,
  type IdentityProvider,
} from "@kin/shared";
import type { KinApi } from "./ports";

export type StrangerAnswer = {
  readonly status: number;
  readonly contentType: string;
  readonly body: string;
};

export type KinApiSubject = {
  readonly api: KinApi;
  readonly identityTokens: Readonly<Record<IdentityProvider, string>>;
  readonly answeredByAStranger: (answer: StrangerAnswer) => KinApi;
  readonly stop?: () => Promise<void>;
};

const alexAndSam: HouseholdSetup = {
  yourName: "Alex",
  otherMembers: [{ name: "Sam", email: "sam@example.com" }],
  language: "en",
};

const someTopicId = TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");

export const describeKinApi = (
  name: string,
  makeSubject: () => Promise<KinApiSubject>,
) => {
  describe(`KinApi: ${name}`, () => {
    let subject: KinApiSubject;
    beforeEach(async () => {
      subject = await makeSubject();
    });
    afterEach(async () => {
      await subject.stop?.();
    });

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
      expect(await subject.api.getHousehold(sessionToken)).toEqual(created);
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
        { id: alex.id, name: "Alex", linked: true },
        { id: sam.id, name: "Sam", email: "sam@example.com", linked: false },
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

    it.each(["deleteHousehold", "exportHousehold"] as const)(
      "treats %s with a session token it never issued as signed out",
      async (call) => {
        expect(await subject.api[call]("made-up")).toEqual({ ok: false, error: "signed-out" });
      },
    );

    describe("an answer that doesn't come from Kin", () => {
      const callsThatReadA404 = [
        ["getHousehold", (api: KinApi) => api.getHousehold("any")],
        ["updateHousehold", (api: KinApi) => api.updateHousehold("any", { members: [] })],
        ["deleteHousehold", (api: KinApi) => api.deleteHousehold("any")],
        ["exportHousehold", (api: KinApi) => api.exportHousehold("any")],
        ["listTopics", (api: KinApi) => api.listTopics("any")],
        ["addTopic", (api: KinApi) => api.addTopic("any", { text: "Daycare", private: false })],
        ["updateTopic", (api: KinApi) => api.updateTopic("any", someTopicId, { text: "Daycare" })],
        ["removeTopic", (api: KinApi) => api.removeTopic("any", someTopicId)],
        ["reorderTopics", (api: KinApi) => api.reorderTopics("any", [])],
        ["getMeetingSchedule", (api: KinApi) => api.getMeetingSchedule("any")],
        [
          "setMeetingSchedule",
          (api: KinApi) =>
            api.setMeetingSchedule("any", {
              cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
              time: "19:00",
              timeZone: "America/New_York",
            }),
        ],
        ["changeOccurrence", (api: KinApi) => api.changeOccurrence("any", "2026-11-03", { kind: "skip" })],
        ["startMeeting", (api: KinApi) => api.startMeeting("any")],
      ] as const;

      it.each([
        ["an empty body", { status: 404, contentType: "text/plain", body: "" }],
        ["a gateway's page", { status: 404, contentType: "text/html", body: "<h1>Not Found</h1>" }],
        ["an error Kin doesn't send", { status: 404, contentType: "application/json", body: '{"error":"not-found"}' }],
      ])("treats a 404 with %s as unreachable on every call", async (_, answer) => {
        const api = subject.answeredByAStranger(answer);

        for (const [name, call] of callsThatReadA404) {
          expect([name, await call(api)]).toEqual([name, { ok: false, error: "unreachable" }]);
        }
      });

      it("treats a 2xx other than 204 as unreachable when deleting", async () => {
        const api = subject.answeredByAStranger({
          status: 200,
          contentType: "text/html",
          body: "<h1>Sign in to the Wi-Fi</h1>",
        });

        expect(await api.deleteHousehold("any")).toEqual({ ok: false, error: "unreachable" });
        expect(await api.removeTopic("any", someTopicId)).toEqual({ ok: false, error: "unreachable" });
      });
    });

    describe("the Meeting Schedule", () => {
      const everyTuesday = {
        cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
        time: "19:00",
        timeZone: "America/New_York",
      } as const;

      const withSchedule = async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);
        const saved = await subject.api.setMeetingSchedule(sessionToken, everyTuesday);
        if (!saved.ok) throw new Error(`setting the schedule failed: ${saved.error}`);
        return { sessionToken, saved: saved.value };
      };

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

      it("sets the schedule, lists Tuesdays at 19:00, and sends the invite to Sam's email", async () => {
        const { sessionToken, saved } = await withSchedule();

        expect(saved.invites).toBe("sent");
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

        expect(again).toEqual({ ok: true, value: { schedule: saved.schedule, invites: "unchanged" } });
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

        expect(saved.ok && saved.value.invites).toBe("no-recipients");
      });

      it("skips the next Meeting, keeping it listed", async () => {
        const { sessionToken, saved } = await withSchedule();
        const [next] = saved.schedule.upcoming;

        const skipped = await subject.api.changeOccurrence(sessionToken, next?.occurrence ?? "", { kind: "skip" });

        expect(skipped.ok && skipped.value.schedule.upcoming[0]).toMatchObject({
          occurrence: next?.occurrence,
          status: "skipped",
        });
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

      it("starts a Meeting now, and joins it when asked again", async () => {
        const sessionToken = await signIn();
        await setUpAlexAndSam(sessionToken);

        const started = await subject.api.startMeeting(sessionToken);
        const again = await subject.api.startMeeting(sessionToken);

        expect(started.ok && started.value.status).toBe("in-progress");
        expect(again).toEqual(started);
      });

      it.each(["getMeetingSchedule", "startMeeting"] as const)(
        "treats %s with a session token it never issued as signed out",
        async (call) => {
          expect(await subject.api[call]("made-up")).toEqual({ ok: false, error: "signed-out" });
        },
      );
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
        const { alex } = await setUpAlexAndSam(sessionToken);
        return { sessionToken, alex };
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

      it("refuses a Topic once the inbox is full", async () => {
        const { sessionToken } = await readyForTopics();
        for (let i = 0; i < MAX_OPEN_TOPICS; i++) await add(sessionToken, `Topic ${i}`);

        expect(await subject.api.addTopic(sessionToken, { text: "One more", private: false })).toEqual({
          ok: false,
          error: "topic-inbox-full",
        });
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

      it("refuses an order from an out-of-date inbox", async () => {
        const { sessionToken } = await readyForTopics();
        const daycare = await add(sessionToken, "Daycare costs");
        await add(sessionToken, "Plan a weekend away");

        expect(await subject.api.reorderTopics(sessionToken, [daycare.id])).toEqual({
          ok: false,
          error: "order-out-of-date",
        });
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
  });
};
