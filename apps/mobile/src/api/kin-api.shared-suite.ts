import { EXPORTS_PER_MINUTE, MemberId, type HouseholdSetup, type IdentityProvider } from "@kin/shared";
import type { KinApi } from "./ports";

// The single description of how any KinApi behaves. Runs against the
// in-memory fake (fast suite) and against the HTTP adapter talking to the real
// API on fakes (integration suite), so the fake can't drift from the API.
export type KinApiSubject = {
  readonly api: KinApi;
  // An identity token this API accepts from each provider.
  readonly identityTokens: Readonly<Record<IdentityProvider, string>>;
  readonly stop?: () => Promise<void>;
};

const alexAndSam: HouseholdSetup = {
  yourName: "Alex",
  otherMembers: [{ name: "Sam", email: "sam@example.com" }],
  language: "en",
};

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

    // Sets up Alex and Sam's Household, returning its Members.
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

    it("can't edit before setup", async () => {
      expect(
        await subject.api.updateHousehold(await signIn(), {
          members: [{ id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alexandra" }],
        }),
      ).toEqual({ ok: false, error: "household-not-set-up" });
    });
  });
};
