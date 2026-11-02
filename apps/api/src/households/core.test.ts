import { HouseholdId, err, MemberId, ok } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Identity } from "../sessions/core";
import { afterHouseholdCreated, setUpHousehold, toHouseholdView, updateHousehold, type Household } from "./core";

const alexIdentity: Identity = { provider: "apple", subject: "apple-alex" };

const ids = {
  householdId: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  yourMemberId: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  partnerMemberId: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
};

describe("setUpHousehold", () => {
  it("makes the signed-in user the linked first Member and the partner unlinked", () => {
    const result = setUpHousehold({
      existing: undefined,
      ids,
      identity: alexIdentity,
      setup: {
        yourName: "Alex",
        partnerName: "Sam",
        partnerEmail: "sam@example.com",
        language: "en",
      },
    });

    expect(result).toEqual({
      ok: true,
      value: {
        id: ids.householdId,
        language: "en",
        members: [
          { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
          { id: ids.partnerMemberId, name: "Sam", email: "sam@example.com" },
        ],
      },
    });
  });

  it("refuses when the signed-in user already has a Household", () => {
    const setup = { yourName: "Alex", partnerName: "Sam", language: "en" } as const;
    const first = setUpHousehold({ existing: undefined, ids, identity: alexIdentity, setup });
    if (!first.ok) throw new Error("first setup failed");

    expect(
      setUpHousehold({ existing: first.value, ids, identity: alexIdentity, setup }),
    ).toEqual({ ok: false, error: "household-already-set-up" });
  });
});

describe("updateHousehold", () => {
  const alexAndSam: Household = {
    id: ids.householdId,
    language: "en",
    members: [
      { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
      { id: ids.partnerMemberId, name: "Sam", email: "sam@example.com" },
    ],
  };

  it("renames both Members and changes the partner's email", () => {
    expect(
      updateHousehold(alexAndSam, alexIdentity, {
        yourName: "Alexandra",
        partnerName: "Samuel",
        partnerEmail: "samuel@example.com",
      }),
    ).toEqual({
      ...alexAndSam,
      members: [
        { id: ids.yourMemberId, name: "Alexandra", identity: alexIdentity },
        { id: ids.partnerMemberId, name: "Samuel", email: "samuel@example.com" },
      ],
    });
  });

  it("keeps what isn't changed and removes the partner's email on null", () => {
    expect(
      updateHousehold(alexAndSam, alexIdentity, { partnerEmail: null }),
    ).toEqual({
      ...alexAndSam,
      members: [
        { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
        { id: ids.partnerMemberId, name: "Sam" },
      ],
    });
  });
});

describe("toHouseholdView", () => {
  it("marks the Member the viewer is linked to as you, wherever they sit", () => {
    const samIdentity: Identity = { provider: "apple", subject: "apple-sam" };
    const bothLinked: Household = {
      id: ids.householdId,
      language: "en",
      members: [
        { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
        { id: ids.partnerMemberId, name: "Sam", identity: samIdentity },
      ],
    };

    expect(toHouseholdView(bothLinked, samIdentity).members).toEqual([
      { id: ids.yourMemberId, name: "Alex", linked: true, you: false },
      { id: ids.partnerMemberId, name: "Sam", linked: true, you: true },
    ]);
  });
});

describe("afterHouseholdCreated", () => {
  const alexAndSam: Household = {
    id: ids.householdId,
    language: "en",
    members: [
      { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
      { id: ids.partnerMemberId, name: "Sam" },
    ],
  };

  it("returns the new Household as the creator sees it", () => {
    expect(afterHouseholdCreated(ok(undefined), alexAndSam, alexIdentity)).toEqual({
      ok: true,
      value: toHouseholdView(alexAndSam, alexIdentity),
    });
  });

  it("reports the Household already set up when a racing setup linked the identity first", () => {
    expect(
      afterHouseholdCreated(err("identity-already-linked"), alexAndSam, alexIdentity),
    ).toEqual({ ok: false, error: "household-already-set-up" });
  });
});
