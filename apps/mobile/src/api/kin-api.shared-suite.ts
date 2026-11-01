import type { CoupleSetup } from "@kin/shared";
import type { KinApi } from "./ports";

// The single description of how any KinApi behaves. Runs against the
// in-memory fake (fast suite) and against the HTTP adapter talking to the real
// API on fakes (integration suite), so the fake can't drift from the API.
export type KinApiSubject = {
  readonly api: KinApi;
  // An identity token this API accepts.
  readonly identityToken: string;
  readonly stop?: () => Promise<void>;
};

const alexAndSam: CoupleSetup = {
  yourName: "Alex",
  partnerName: "Sam",
  partnerEmail: "sam@example.com",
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

    const signIn = async () => {
      const signedIn = await subject.api.signIn({
        provider: "apple",
        identityToken: subject.identityToken,
      });
      if (!signedIn.ok) throw new Error(`sign-in failed: ${signedIn.error}`);
      return signedIn.value.sessionToken;
    };

    it("refuses an identity token it doesn't accept", async () => {
      expect(
        await subject.api.signIn({ provider: "apple", identityToken: "forged" }),
      ).toEqual({ ok: false, error: "invalid-identity-token" });
    });

    it("treats a session token it never issued as signed out", async () => {
      expect(await subject.api.getCouple("made-up")).toEqual({
        ok: false,
        error: "signed-out",
      });
    });

    it("has no Couple for a new sign-in", async () => {
      expect(await subject.api.getCouple(await signIn())).toEqual({
        ok: false,
        error: "couple-not-set-up",
      });
    });

    it("sets up the Couple with the caller as the linked you", async () => {
      const sessionToken = await signIn();

      const created = await subject.api.setUpCouple(sessionToken, alexAndSam);

      expect(created.ok && created.value.members).toMatchObject([
        { name: "Alex", linked: true, you: true },
        { name: "Sam", email: "sam@example.com", linked: false, you: false },
      ]);
      expect(await subject.api.getCouple(sessionToken)).toEqual(created);
    });

    it("refuses a second setup", async () => {
      const sessionToken = await signIn();
      await subject.api.setUpCouple(sessionToken, alexAndSam);

      expect(await subject.api.setUpCouple(sessionToken, alexAndSam)).toEqual({
        ok: false,
        error: "couple-already-set-up",
      });
    });

    it("edits names, keeps what isn't changed, and removes the email on null", async () => {
      const sessionToken = await signIn();
      await subject.api.setUpCouple(sessionToken, alexAndSam);

      await subject.api.updateCouple(sessionToken, { yourName: "Alexandra" });
      const updated = await subject.api.updateCouple(sessionToken, { partnerEmail: null });

      expect(updated.ok && updated.value.members).toEqual([
        expect.objectContaining({ name: "Alexandra", you: true }),
        expect.not.objectContaining({ email: expect.anything() }),
      ]);
      expect(updated.ok && updated.value.members[1].name).toBe("Sam");
    });

    it("can't edit before setup", async () => {
      expect(
        await subject.api.updateCouple(await signIn(), { yourName: "Alexandra" }),
      ).toEqual({ ok: false, error: "couple-not-set-up" });
    });
  });
};
