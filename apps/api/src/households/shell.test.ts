import { describe, expect, it } from "vitest";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { makeHouseholds } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;

const setup = {
  yourName: "Alex",
  partnerName: "Sam",
  partnerEmail: "sam@example.com",
  language: "en",
} as const;

// The fake hands out ids in this order: Household, your Member, partner Member.
const householdId = "00000000-0000-4000-8000-000000000001";
const yourMemberId = "00000000-0000-4000-8000-000000000002";
const partnerMemberId = "00000000-0000-4000-8000-000000000003";

const makeTestHouseholds = () =>
  makeHouseholds({
    householdsRepository: makeFakeHouseholdsRepository(),
    idGenerator: makeFakeIdGenerator(),
  });

describe("setUpHousehold", () => {
  it("creates the Household, which the signed-in user can then load", async () => {
    const households = makeTestHouseholds();
    const alexAndSam = {
      id: householdId,
      language: "en",
      members: [
        { id: yourMemberId, name: "Alex", linked: true, you: true },
        { id: partnerMemberId, name: "Sam", email: "sam@example.com", linked: false, you: false },
      ],
    };

    expect(await households.setUpHousehold(alex, setup)).toEqual({
      ok: true,
      value: alexAndSam,
    });
    expect(await households.getHouseholdFor(alex)).toEqual({ ok: true, value: alexAndSam });
  });

  it("refuses a second setup by the same user", async () => {
    const households = makeTestHouseholds();
    await households.setUpHousehold(alex, setup);

    expect(await households.setUpHousehold(alex, setup)).toEqual({
      ok: false,
      error: "household-already-set-up",
    });
  });
});

describe("getHouseholdFor", () => {
  it("reports household-not-set-up before setup", async () => {
    expect(await makeTestHouseholds().getHouseholdFor(alex)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });
});

describe("updateHouseholdFor", () => {
  it("saves the edited names and partner email", async () => {
    const households = makeTestHouseholds();
    await households.setUpHousehold(alex, setup);

    await households.updateHouseholdFor(alex, { partnerName: "Samuel", partnerEmail: null });

    const loaded = await households.getHouseholdFor(alex);
    expect(loaded.ok && loaded.value.members).toEqual([
      { id: yourMemberId, name: "Alex", linked: true, you: true },
      { id: partnerMemberId, name: "Samuel", linked: false, you: false },
    ]);
  });

  it("reports household-not-set-up before setup", async () => {
    expect(
      await makeTestHouseholds().updateHouseholdFor(alex, { yourName: "Alexandra" }),
    ).toEqual({ ok: false, error: "household-not-set-up" });
  });
});
