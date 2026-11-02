import { MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { makeHouseholds } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;

const setup = {
  yourName: "Alex",
  otherMembers: [{ name: "Sam", email: "sam@example.com" }],
  language: "en",
} as const;

// The fake hands out ids in this order: Household, your Member, then each
// other Member.
const householdId = "00000000-0000-4000-8000-000000000001";
const yourMemberId = MemberId.parse("00000000-0000-4000-8000-000000000002");
const partnerMemberId = MemberId.parse("00000000-0000-4000-8000-000000000003");
const thirdMemberId = MemberId.parse("00000000-0000-4000-8000-000000000004");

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

  it("creates a Household of three, keeping the Members' order", async () => {
    const households = makeTestHouseholds();

    await households.setUpHousehold(alex, {
      ...setup,
      otherMembers: [{ name: "Sam" }, { name: "Robin" }],
    });

    const loaded = await households.getHouseholdFor(alex);
    expect(loaded.ok && loaded.value.members).toEqual([
      { id: yourMemberId, name: "Alex", linked: true, you: true },
      { id: partnerMemberId, name: "Sam", linked: false, you: false },
      { id: thirdMemberId, name: "Robin", linked: false, you: false },
    ]);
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

    await households.updateHouseholdFor(alex, {
      members: [{ id: partnerMemberId, name: "Samuel", email: null }],
    });

    const loaded = await households.getHouseholdFor(alex);
    expect(loaded.ok && loaded.value.members).toEqual([
      { id: yourMemberId, name: "Alex", linked: true, you: true },
      { id: partnerMemberId, name: "Samuel", linked: false, you: false },
    ]);
  });

  it("refuses to change a Member outside the Household, saving nothing", async () => {
    const households = makeTestHouseholds();
    const created = await households.setUpHousehold(alex, setup);

    expect(
      await households.updateHouseholdFor(alex, {
        members: [
          { id: yourMemberId, name: "Alexandra" },
          { id: thirdMemberId, name: "Robin" },
        ],
      }),
    ).toEqual({ ok: false, error: "member-not-in-household" });
    expect(await households.getHouseholdFor(alex)).toEqual(created);
  });

  it("reports household-not-set-up before setup", async () => {
    expect(
      await makeTestHouseholds().updateHouseholdFor(alex, {
        members: [{ id: yourMemberId, name: "Alexandra" }],
      }),
    ).toEqual({ ok: false, error: "household-not-set-up" });
  });
});
