import { describe, expect, it } from "vitest";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeCouplesRepository } from "./fake-couples-repository";
import { makeCouples } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;

const setup = {
  yourName: "Alex",
  partnerName: "Sam",
  partnerEmail: "sam@example.com",
  language: "en",
} as const;

// The fake hands out ids in this order: Couple, your Member, partner Member.
const coupleId = "00000000-0000-4000-8000-000000000001";
const yourMemberId = "00000000-0000-4000-8000-000000000002";
const partnerMemberId = "00000000-0000-4000-8000-000000000003";

const makeTestCouples = () =>
  makeCouples({
    couplesRepository: makeFakeCouplesRepository(),
    idGenerator: makeFakeIdGenerator(),
  });

describe("setUpCouple", () => {
  it("creates the Couple, which the signed-in user can then load", async () => {
    const couples = makeTestCouples();
    const alexAndSam = {
      id: coupleId,
      language: "en",
      members: [
        { id: yourMemberId, name: "Alex", linked: true, you: true },
        { id: partnerMemberId, name: "Sam", email: "sam@example.com", linked: false, you: false },
      ],
    };

    expect(await couples.setUpCouple(alex, setup)).toEqual({
      ok: true,
      value: alexAndSam,
    });
    expect(await couples.getCoupleFor(alex)).toEqual({ ok: true, value: alexAndSam });
  });

  it("refuses a second setup by the same user", async () => {
    const couples = makeTestCouples();
    await couples.setUpCouple(alex, setup);

    expect(await couples.setUpCouple(alex, setup)).toEqual({
      ok: false,
      error: "couple-already-set-up",
    });
  });
});

describe("getCoupleFor", () => {
  it("reports couple-not-set-up before setup", async () => {
    expect(await makeTestCouples().getCoupleFor(alex)).toEqual({
      ok: false,
      error: "couple-not-set-up",
    });
  });
});

describe("updateCoupleFor", () => {
  it("saves the edited names and partner email", async () => {
    const couples = makeTestCouples();
    await couples.setUpCouple(alex, setup);

    await couples.updateCoupleFor(alex, { partnerName: "Samuel", partnerEmail: null });

    const loaded = await couples.getCoupleFor(alex);
    expect(loaded.ok && loaded.value.members).toEqual([
      { id: yourMemberId, name: "Alex", linked: true, you: true },
      { id: partnerMemberId, name: "Samuel", linked: false, you: false },
    ]);
  });

  it("reports couple-not-set-up before setup", async () => {
    expect(
      await makeTestCouples().updateCoupleFor(alex, { yourName: "Alexandra" }),
    ).toEqual({ ok: false, error: "couple-not-set-up" });
  });
});
